-- Run as postgres. All account IDs and test data live only in this transaction.
begin;
select set_config('n1.test_owner', gen_random_uuid()::text, true);
select set_config('n1.test_other', gen_random_uuid()::text, true);
insert into auth.users (id) values (current_setting('n1.test_owner')::uuid), (current_setting('n1.test_other')::uuid);
select set_config('request.jwt.claims', jsonb_build_object('sub',current_setting('n1.test_owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$
declare
  owner_id uuid := auth.uid();
  other_id uuid := current_setting('n1.test_other')::uuid;
  mutation uuid := gen_random_uuid();
  sheet jsonb := '{"active":"base","base":{"attempt":{"answers":{"L1":1,"Q1":2,"Q2":1},"instant":false,"submitted":false,"flags":[],"current":0}}}';
  mistakes jsonb := '[
    {"id":"L1","kind":"base","answer":2,"choices":3,"category":"聴解","subtype":"test","page":"2","stem":"L","explanation":"a"},
    {"id":"Q1","kind":"base","answer":1,"choices":4,"category":"文法","subtype":"test","page":"1","stem":"Q","explanation":"b"},
    {"id":"Q2","kind":"base","answer":1,"choices":4,"category":"文法","stem":"right","explanation":"c"},
    {"id":"Q3","kind":"base","answer":1,"choices":4,"category":"文法","stem":"blank","explanation":"d"}]';
  result jsonb;
  backup jsonb;
begin
  if has_table_privilege('anon','public.practice_progress','select')
    or has_function_privilege('anon','public.sync_practice_progress(uuid,text,bigint,uuid,jsonb,jsonb)','execute')
    then raise exception 'anonymous privilege'; end if;
  perform public.sync_practice_progress(owner_id,'2026-12:0',0,gen_random_uuid(),sheet,mistakes);
  if exists(select from public.wrong_answers) then raise exception 'premature grading or RLS error'; end if;
  sheet := jsonb_set(sheet,'{base,attempt,submitted}','true');
  result := public.sync_practice_progress(owner_id,'2026-12:0',1,mutation,sheet,mistakes);
  if result->>'added' <> '2' or result->>'revision' <> '2' or result->>'updated_at' is null then raise exception 'grade failed'; end if;
  result := public.sync_practice_progress(owner_id,'2026-12:0',1,mutation,sheet,mistakes);
  if result->>'revision' <> '2' or result->>'added' <> '0' then raise exception 'duplicate mutation'; end if;
  result := public.sync_practice_progress(owner_id,'2026-12:0',1,gen_random_uuid(),'{"active":"base"}','[]');
  if result->>'conflict' is distinct from 'true' then raise exception 'stale mutation accepted'; end if;
  update public.wrong_answers set review_count=9, explanation='edited' where question_number=1;
  perform public.sync_practice_progress(owner_id,'2026-12:1',0,gen_random_uuid(),sheet,mistakes);
  if not exists(select from public.wrong_answers where question_number=1 and review_count=9 and explanation='edited')
    or not exists(select from public.wrong_answers where question_number=101 and jsonb_array_length(options)=3)
    then raise exception 'notebook entry mismatch'; end if;
  select jsonb_agg(to_jsonb(w)) into backup from public.wrong_answers w;
  if public.replace_wrong_answers(backup) <> 2 then raise exception 'import failed'; end if;
  delete from public.wrong_answers where question_number=101;
  perform public.sync_practice_progress(owner_id,'2026-12:0',2,gen_random_uuid(),sheet,mistakes);
  if exists(select from public.wrong_answers where question_number=101) then raise exception 'deleted entry recreated'; end if;
  begin
    perform public.sync_practice_progress(other_id,'2026-12:1',0,gen_random_uuid(),sheet,mistakes);
    raise exception 'owner spoofing accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'role','authenticated')::text,true);
  if exists(select from public.practice_progress) or exists(select from public.wrong_answers) then raise exception 'cross account read'; end if;
  begin
    insert into public.practice_progress values (owner_id,'2026-12:2',1,gen_random_uuid(),sheet,now());
    raise exception 'cross account insert';
  exception when insufficient_privilege then null;
  end;
  perform public.sync_practice_progress(other_id,'2026-12:0',0,gen_random_uuid(),jsonb_set(sheet,'{base,attempt}','{"instant":true,"answers":{"Q1":2}}'),mistakes);
  if (select count(*) from public.wrong_answers) <> 1 then raise exception 'instant grading'; end if;
end;
$$;
select 'practice sync checks passed' as result;
rollback;
