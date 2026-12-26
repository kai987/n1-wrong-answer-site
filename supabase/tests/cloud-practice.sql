-- Rolled back: pg_net cannot send test requests until commit.
begin;
select set_config('n1.sample',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('n1.sample')::uuid);
insert into n1_enrichment.learner(user_id) values(current_setting('n1.sample')::uuid)
on conflict(singleton) do update set user_id=excluded.user_id;
insert into n1_enrichment.cloud_config(endpoint,key_id,enabled)
values('https://sample.test.workers.dev/v1/material',vault.create_secret(encode(extensions.gen_random_bytes(32),'hex')),true)
on conflict(singleton) do update set endpoint=excluded.endpoint,key_id=excluded.key_id,enabled=true;
delete from n1_enrichment.deliveries;
delete from n1_enrichment.usage_day;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('n1.sample'),'role','authenticated')::text,true);
set local role authenticated;
select public.sync_practice_progress(auth.uid(),'2025-12:3',0,gen_random_uuid(),
  '{"active":"base","base":{"attempt":{"answers":{"Q47":1,"Q52":4},"instant":true,"submitted":false,"flags":[],"current":0}}}',
  '[{"id":"Q47","kind":"base","answer":2,"choices":4,"category":"読解","subtype":"短文","page":"15","stem":"問題 8 · 第 47 题（短文）","explanation":"参考答案为选项 2，请对照原卷第 15 页复习。"},
    {"id":"Q52","kind":"base","answer":1,"choices":4,"category":"読解","subtype":"中文","page":"19–20","stem":"問題 9 · 第 52 题（中文）","explanation":"参考答案为选项 1，请对照原卷第 19–20 页复习。"}]');
reset role;
do $test$
declare
  f n1_enrichment.deliveries;
  secret_text text;
  mac text;
  task jsonb;
  wire jsonb;
  response jsonb;
begin
  if (select count(*) from n1_enrichment.deliveries)<>2 then raise exception 'Submission did not dispatch'; end if;
  if n1_enrichment.dispatch()<>0 then raise exception 'Duplicate dispatch'; end if;
  select d.* into strict f from n1_enrichment.deliveries d join public.wrong_answers w on w.id=d.item_id where question_number=47;
  select decrypted_secret into secret_text from vault.decrypted_secrets v join n1_enrichment.cloud_config c on v.id=c.key_id;
  select convert_from(body,'UTF8')::jsonb,headers->>'x-n1-signature' into strict wire,mac from net.http_request_queue where id=f.request_id;
  if (wire-'request'-'ts')<>'{}'::jsonb or mac is distinct from encode(extensions.hmac(wire::text,secret_text,'sha256'),'hex')
    then raise exception 'Invalid webhook'; end if;
  if public.n1_material_exchange(f.correlation,mac,null) is not null then raise exception 'Webhook signature cannot claim'; end if;
  mac:=encode(extensions.hmac('n1-exchange-v1:'||f.correlation::text,secret_text,'sha256'),'hex');
  set local role anon;
  task:=public.n1_material_exchange(f.correlation,mac,null);
  if task is distinct from '{"exam":"2025-12","qid":"Q47","chosen":1,"correct":2}'::jsonb then raise exception 'Claim failed'; end if;
  if public.n1_material_exchange(f.correlation,mac,null) is not null then raise exception 'Duplicate claim'; end if;
  response:=$data$ {"failure":"answer","usage":{"input":200,"output":25}} $data$::jsonb;
  task:=public.n1_material_exchange(f.correlation,mac,response);
  if task->>'saved' is distinct from (not (response?'failure'))::text then raise exception 'Callback failed'; end if;
  if public.n1_material_exchange(f.correlation,mac,response) is not null then raise exception 'Replayed completion'; end if;
  reset role;
  if (select count(*) from n1_enrichment.deliveries)<>1 then raise exception 'Bad queue state'; end if;
  update n1_enrichment.deliveries set sent=now()-interval '5 minutes';
  perform n1_enrichment.sweep();
  if exists(select from n1_enrichment.deliveries) or not exists(select from n1_enrichment.pending where qid='Q52' and attempts=1)
    then raise exception 'Lease recovery failed'; end if;
  if exists(select from public.wrong_answers where user_id=current_setting('n1.sample')::uuid and review_count<>0)
    then raise exception 'Review state changed'; end if;
end;
$test$;
select 'cloud protocol checks passed' as result;
rollback;
