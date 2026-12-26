-- Disposable accounts, exercises and analysis. Run with administrative SQL.
begin;
do $test$
declare
  learner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  paper text := '2025-12';
  sheet jsonb := '{"active":"base","base":{"attempt":{"answers":{"Q47":1,"L20":1},"instant":true,"submitted":false,"flags":[],"current":0}}}';
  mistakes jsonb := '[
    {"id":"Q47","kind":"base","answer":2,"choices":4,"category":"読解","subtype":"短文","page":"15","stem":"問題 8 · 第 47 题（短文）","explanation":"test"},
    {"id":"L20","kind":"base","answer":3,"choices":3,"category":"聴解","subtype":"即時応答","page":"42","stem":"問題 4 · 4 番（即時応答）","explanation":"test"}]';
  reading jsonb := '{
    "stem":"テストの問い","options":["甲","乙","丙","丁"],
    "context":"ここにはテスト用の要約が入る。",
    "passage":"これはテスト専用の文章です。問題の選択肢について考えましょう。",
    "option_explanations":[
      "① 错误。这一项遗漏了阅读材料中明确限定的时间和范围。",
      "② 正确。这个选择与短文最后一段强调的核心观点一致。",
      "③ 错误。短文举出的例子只适用于部分情形，不能推广到所有情况。",
      "④ 错误。题目问的是原因，这个选项只说明了事情发生后的结果。"],
    "explanation":"用于测试正确解释的内容。","wrong_reason":"用于测试个人误选原因。","key_point":"复习时间和范围。"}';
  body jsonb;
  item uuid;
  old_sheet jsonb;
  n int;
begin
  if has_schema_privilege('anon','n1_enrichment','usage') or
     has_schema_privilege('authenticated','n1_enrichment','usage') or
     has_function_privilege('authenticated','n1_enrichment.complete(jsonb)','execute') then
    raise exception 'Private worker exposed';
  end if;
  insert into auth.users(id) values (learner_id),(other_id);
  -- Temporarily point the one private worker at the test owner in this transaction only.
  insert into n1_enrichment.learner(user_id) values(learner_id)
    on conflict (singleton) do update set user_id=excluded.user_id;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'role','authenticated')::text,true);
  perform public.sync_practice_progress(other_id,paper||':0',0,gen_random_uuid(),sheet,mistakes);
  if exists(select from n1_enrichment.pending) then raise exception 'Cross account leak'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',learner_id,'role','authenticated')::text,true);
  perform public.sync_practice_progress(learner_id,paper||':0',0,gen_random_uuid(),sheet,mistakes);
  select to_jsonb(p) into old_sheet from public.practice_progress p where user_id=learner_id;
  if (select count(*) from n1_enrichment.due)<>2 then raise exception 'Pending count'; end if;

  select id,to_jsonb(d)||jsonb_build_object('source',mistakes->0,'content',reading) into strict item,body
    from n1_enrichment.due d where qid='Q47';
  begin
    perform n1_enrichment.complete(body#-'{content,passage}');
    raise exception 'Missing passage';
  exception when raise_exception then if sqlerrm<>'Incomplete question or option analysis' then raise; end if;
  end;
  if n1_enrichment.complete(jsonb_set(body,'{chosen}','3')) or
     n1_enrichment.complete(jsonb_set(body,'{source,answer}','2')||'{"exam":"2016-12"}') then
    raise exception 'Wrong selection or exam accepted';
  end if;
  update public.wrong_answers set review_count=8,review_step=2,last_result='known' where id=item;
  if n1_enrichment.complete(jsonb_set(body,'{version}','"2000-01-01T00:00:00Z"')) then raise exception 'Stale version'; end if;
  select body||jsonb_build_object('version',version) into body from n1_enrichment.due where id=item;
  if not n1_enrichment.complete(body) then raise exception 'Completion failed'; end if;
  if n1_enrichment.complete(body) then raise exception 'Replayed completion'; end if;
  if not exists(select from public.wrong_answers where id=item and passage=reading->>'passage'
      and option_explanations=reading->'option_explanations' and review_count=8 and review_step=2
      and last_result='known' and user_answer=1 and correct_answer=2) then raise exception 'Review lost'; end if;
  if (select to_jsonb(p) from public.practice_progress p where user_id=learner_id) is distinct from old_sheet
    then raise exception 'Practice sheet changed'; end if;

  select id,to_jsonb(d)||jsonb_build_object('source',mistakes->1,'content',reading) into strict item,body
    from n1_enrichment.due d where qid='L20';
  if not n1_enrichment.defer_item(item,(body->>'version')::timestamptz,'source') then raise exception 'Could not defer'; end if;
  if exists(select from n1_enrichment.due where id=item) then raise exception 'Retry backoff'; end if;
  update n1_enrichment.retry set retry_at=now()-interval '1 minute' where item_id=item;
  body := jsonb_set(body#-'{content,options,3}'#-'{content,option_explanations,3}'#-'{content,passage}',
     '{content,option_explanations,1}','"② 错误。这里的时间与录音中约定的最终集合时间并不相同。"');
  body := jsonb_set(body,'{content,option_explanations,2}','"③ 正确。对话最后确认了出行时间，这项复述了双方最后的约定。"');
  if not n1_enrichment.complete(body) then raise exception 'Three-option item'; end if;
  if exists(select from n1_enrichment.retry where item_id=item) then
    raise exception 'Three-option item or cleanup'; end if;
  perform public.sync_practice_progress(learner_id,paper||':0',1,gen_random_uuid(),sheet,mistakes);
  if exists(select from n1_enrichment.pending) then raise exception 'Requeued an enriched item'; end if;
  perform public.sync_practice_progress(learner_id,'2025-07:0',0,gen_random_uuid(),sheet,mistakes);
  select id,to_jsonb(d)||jsonb_build_object('source',mistakes->0,'content',reading) into strict item,body
    from n1_enrichment.due d where qid='Q47';
  update public.wrong_answers set key_point='manual note' where id=item;
  if n1_enrichment.complete(body) or exists(select from n1_enrichment.pending where id=item) then
    raise exception 'Manual notes replaced'; end if;
  delete from public.wrong_answers where user_id=learner_id and source_exam='2025-07';
  select count(*) into n from n1_enrichment.pending;
  if n<>0 then raise exception 'Deleted item still waiting'; end if;
end;
$test$;
select 'material queue tests passed' as result;
rollback;
