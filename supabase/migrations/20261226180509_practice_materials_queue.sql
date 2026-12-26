-- A private, opt-in work list. No browser grants, API endpoints, triggers,
-- network calls or background locks on the learner's answer submission path.
create schema n1_enrichment;
revoke all on schema n1_enrichment from public, anon, authenticated, service_role;

create table n1_enrichment.learner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
create table n1_enrichment.retry (
  item_id uuid primary key references public.wrong_answers(id) on delete cascade,
  attempts integer not null default 1,
  retry_at timestamptz not null,
  reason text not null check (reason in ('source','answer','layout','validation'))
);
alter table n1_enrichment.learner enable row level security;
alter table n1_enrichment.retry enable row level security;

-- Use the notebook itself as the durable queue. Duplicate submissions, deletes
-- and offline imports cannot leave orphan work. No passage or learner text in
-- the result. A manually edited item must never be silently replaced.
create view n1_enrichment.pending with (security_invoker=true) as
select w.id, w.updated_at as version, w.source_exam as exam,
       case when w.category='聴解' then 'L'||(w.question_number-100) else 'Q'||w.question_number end as qid,
       w.user_answer as chosen, w.correct_answer as correct,
       coalesce(r.attempts,0) as attempts, r.retry_at, r.reason, w.created_at
from public.wrong_answers w
join n1_enrichment.learner l on l.user_id=w.user_id
left join n1_enrichment.retry r on r.item_id=w.id
where w.user_answer<>w.correct_answer
  and w.source_exam ~ '^20[0-9]{2}-(07|12)$'
  and ((w.category='聴解' and w.question_number between 101 and 199 and w.source_note='真题练习 · L'||(w.question_number-100))
    or (w.category<>'聴解' and w.question_number between 1 and 99 and w.source_note='真题练习 · Q'||w.question_number))
  and w.stem like '問題 % · %（%）'
  and coalesce(w.context,'')='' and coalesce(w.passage,'')='' and coalesce(w.key_point,'')=''
  and w.wrong_reason='练习时选择了选项 '||w.user_answer||'，请结合原题复核。'
  and w.options in ('["选项 1","选项 2","选项 3"]'::jsonb,'["选项 1","选项 2","选项 3","选项 4"]'::jsonb)
  -- Export/import can populate the two automatic explanations from the summary.
  and not exists (
    select from jsonb_array_elements_text(w.option_explanations) with ordinality e(t,i)
    where e.t<>'' and not (e.i=w.user_answer and e.t=w.wrong_reason)
                 and not (e.i=w.correct_answer and e.t=w.explanation)
  );

create view n1_enrichment.due with (security_invoker=true) as
select id,version,exam,qid,chosen,correct,attempts
from n1_enrichment.pending
where retry_at is null or retry_at<=now()
order by attempts,created_at,exam,qid;

create function n1_enrichment.defer_item(p_id uuid,p_version timestamptz,p_reason text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  insert into n1_enrichment.retry as r(item_id,reason,retry_at)
    select id,p_reason,now()+interval '2 hours' from n1_enrichment.due
    where id=p_id and version=p_version
  on conflict (item_id) do update set attempts=r.attempts+1,reason=excluded.reason,
    retry_at=now()+interval '1 hour'*least(24,2*(r.attempts+1));
  return found;
end;
$$;

-- The worker validates against the actual paper and passes back the original
-- model metadata too. Only content columns can be written. Review edits,
-- manual notes, stale workers, deleted rows and similar question numbers
-- from a different exam cannot be overwritten.
create function n1_enrichment.complete(p jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  ref jsonb := p->'source';
  item jsonb := p->'content';
  wid uuid := (p->>'id')::uuid;
  n integer := (ref->>'choices')::integer;
  section text := ref->>'category';
  expected_answer integer := (ref->>'answer')::integer;
begin
  if n is null or n not in (3,4) or expected_answer is null or expected_answer not between 1 and n
    or jsonb_typeof(item) is distinct from 'object'
    or jsonb_typeof(item->'options') is distinct from 'array'
    or jsonb_typeof(item->'option_explanations') is distinct from 'array'
    or jsonb_array_length(item->'options')<>n or jsonb_array_length(item->'option_explanations')<>n
    or exists (select from unnest(array['stem','explanation','wrong_reason','key_point']) k
               where jsonb_typeof(item->k) is distinct from 'string' or btrim(item->>k)='')
    or item->>'stem' like '問題 % · %（%）' or item->>'stem'=ref->>'stem'
    or item->>'explanation' like '参考答案为选项 %请对照原卷%'
    or item->>'wrong_reason' like '练习时选择了选项 %请结合原题复核。'
    or ((section='読解' or ref->>'subtype'='文章の文法') and
        (length(btrim(coalesce(item->>'passage','')))<20 or length(btrim(coalesce(item->>'context','')))<5))
    or (section='聴解' and length(btrim(coalesce(item->>'context','')))<5)
    or exists (select from jsonb_array_elements(item->'options') opt
               where jsonb_typeof(opt)<>'string' or length(btrim(opt#>>'{}')) not between 1 and 2000
                  or btrim(opt#>>'{}') ~ '^(选项|選択肢)?[[:space:]]*[1234①②③④]$')
    or exists (select from jsonb_array_elements(item->'option_explanations') with ordinality e(val,i)
               where jsonb_typeof(e.val)<>'string' or length(btrim(e.val#>>'{}')) not between 25 and 10000
                  or left(e.val#>>'{}',5) <> substr('①②③④',e.i::integer,1) ||
                     case when e.i=expected_answer then ' 正确。' else ' 错误。' end)
    or (select count(distinct substr(v,6)) from jsonb_array_elements_text(item->'option_explanations') v)<>n
  then raise exception 'Incomplete question or option analysis'; end if;

  update public.wrong_answers w set
    stem=item->>'stem',context=nullif(item->>'context',''),passage=nullif(item->>'passage',''),
    options=item->'options',option_explanations=item->'option_explanations',
    explanation=item->>'explanation',wrong_reason=item->>'wrong_reason',key_point=item->>'key_point'
  from n1_enrichment.due d
  where w.id=wid and d.id=w.id and w.updated_at=d.version
    and d.version=(p->>'version')::timestamptz
    and d.exam=p->>'exam' and d.qid=ref->>'id' and d.chosen=(p->>'chosen')::integer
    and d.correct=expected_answer and w.category=section and w.subtype=ref->>'subtype'
    and w.page=ref->>'page' and w.stem=ref->>'stem' and jsonb_array_length(w.options)=n
    and w.explanation in (ref->>'explanation','参考答案为选项 '||expected_answer||'，请对照原卷第 '||w.page||' 页复习。');
  if not found then return false; end if;
  delete from n1_enrichment.retry where item_id=wid;
  return true;
end;
$$;

revoke all on all tables in schema n1_enrichment from public, anon, authenticated, service_role;
revoke all on all functions in schema n1_enrichment from public, anon, authenticated, service_role;
