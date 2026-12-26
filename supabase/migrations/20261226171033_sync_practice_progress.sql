-- Answer sheets and their retries share a revision. A reset writes a tombstone
-- so that a second device cannot bring an old sheet back by mistake.
create table public.practice_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot text not null check (slot ~ '^20[0-9]{2}-(07|12):[0-4]$'),
  revision bigint not null check (revision > 0),
  mutation_id uuid not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 16384),
  updated_at timestamptz not null default now(),
  primary key (user_id, slot)
);

alter table public.practice_progress enable row level security;
revoke all on public.practice_progress from public, anon, authenticated;
grant select, insert, update on public.practice_progress to authenticated;
create policy "Own practice sheets" on public.practice_progress for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Create own practice sheets" on public.practice_progress for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Update own practice sheets" on public.practice_progress for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Listening 問題4 has three options. Preserve four choices for written questions.
alter table public.wrong_answers
  drop constraint wrong_answers_category_check,
  drop constraint wrong_answers_options_count,
  drop constraint wrong_answers_option_explanations_count,
  add constraint wrong_answers_category_check check (category in ('文字・語彙','文法','読解','聴解')),
  add constraint wrong_answers_options_count check (
    jsonb_typeof(options) = 'array' and (jsonb_array_length(options) = 4 or
      (category = '聴解' and jsonb_array_length(options) = 3 and user_answer <= 3 and correct_answer <= 3))
  ),
  add constraint wrong_answers_option_explanations_count check (
    jsonb_typeof(option_explanations) = 'array' and jsonb_array_length(option_explanations) = jsonb_array_length(options)
  );

-- One transaction for the revision check, progress and newly graded mistakes.
-- p_owner guards against an auth session changing while a write is pending.
create or replace function public.sync_practice_progress(
  p_owner uuid, p_slot text, p_revision bigint, p_mutation uuid, p_payload jsonb, p_mistakes jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  previous public.practice_progress%rowtype;
  added integer := 0;
  saved_at timestamptz;
  exam text := split_part(p_slot, ':', 1);
begin
  if uid is null or uid is distinct from p_owner then
    raise exception 'session changed' using errcode = '42501';
  end if;
  if p_revision is null or p_revision < 0 or p_mutation is null
    or jsonb_typeof(p_payload) is distinct from 'object'
    or coalesce(p_payload->>'active','') not in ('base','retry')
    or jsonb_typeof(p_mistakes) is distinct from 'array'
    or jsonb_array_length(p_mistakes) > 120 or octet_length(p_mistakes::text) > 131072 then
    raise exception 'invalid practice update';
  end if;

  -- Serialize creation as well as updates to this user's sheet.
  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || p_slot, 0));
  select * into previous from public.practice_progress
    where user_id = uid and slot = p_slot for update;
  if previous.mutation_id = p_mutation then
    return jsonb_build_object('revision', previous.revision, 'added', 0, 'updated_at', previous.updated_at);
  end if;
  if coalesce(previous.revision, 0) <> p_revision then
    return jsonb_build_object('conflict', true, 'revision', coalesce(previous.revision, 0),
      'payload', previous.payload, 'updated_at', previous.updated_at);
  end if;
  insert into public.practice_progress(user_id, slot, revision, mutation_id, payload)
    values (uid, p_slot, p_revision + 1, p_mutation, p_payload)
    on conflict (user_id, slot) do update set revision = excluded.revision,
      mutation_id = excluded.mutation_id, payload = excluded.payload, updated_at = clock_timestamp()
    returning updated_at into saved_at;

  -- Only accept choices present in a graded sheet. The practice client supplies
  -- public answer metadata, never the private paper, audio, cards or unlock code.
  -- Q1..Q99 keep their existing notebook numbers. L1..L99 use 101..199.
  insert into public.wrong_answers (
    user_id, source_exam, question_number, category, subtype, page, stem, options,
    option_explanations, user_answer, correct_answer, explanation, wrong_reason, source_note
  )
  select uid, exam, substring(m.id from 2)::int + case when left(m.id,1) = 'L' then 100 else 0 end,
    m.category, m.subtype, m.page, m.stem,
    case when m.choices = 3 then '["选项 1","选项 2","选项 3"]'::jsonb
         else '["选项 1","选项 2","选项 3","选项 4"]'::jsonb end,
    case when m.choices = 3 then '["","",""]'::jsonb else '["","","",""]'::jsonb end,
    (s.a->'answers'->>m.id)::int, m.answer, m.explanation,
    '练习时选择了选项 ' || (s.a->'answers'->>m.id) || '，请结合原题复核。', '真题练习 · ' || m.id
  from jsonb_to_recordset(p_mistakes) as m(
    kind text, id text, category text, subtype text, page text, stem text, choices int, answer int, explanation text
  )
  cross join lateral (select p_payload->m.kind->'attempt' as a, previous.payload->m.kind->'attempt' as old) s
  where m.kind in ('base','retry') and m.id ~ '^[QL][1-9][0-9]?$'
    and (left(m.id,1) = 'L') = (m.category = '聴解')
    and m.choices in (3,4) and m.answer between 1 and m.choices
    and (s.a->'instant' = 'true'::jsonb or s.a->'submitted' = 'true'::jsonb)
    and (s.a->'answers'->>m.id)::int between 1 and m.choices
    and (s.a->'answers'->>m.id)::int <> m.answer
    and not coalesce(((s.old->'instant' = 'true'::jsonb or s.old->'submitted' = 'true'::jsonb)
      and s.old->'answers'->m.id = s.a->'answers'->m.id), false)
  on conflict (user_id, source_exam, question_number) do nothing;
  get diagnostics added = row_count;
  return jsonb_build_object('revision', p_revision + 1, 'added', added, 'updated_at', saved_at);
end;
$$;
revoke all on function public.sync_practice_progress(uuid,text,bigint,uuid,jsonb,jsonb) from public, anon;
grant execute on function public.sync_practice_progress(uuid,text,bigint,uuid,jsonb,jsonb) to authenticated;

-- Accept backups containing all exam sessions, including 3-choice listening items.
create or replace function public.replace_wrong_answers(p_items jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_count integer := 0;
begin
  if v_user_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'import payload must be an array'; end if;
  if jsonb_array_length(p_items) < 1 then raise exception 'import payload cannot be empty'; end if;
  if jsonb_array_length(p_items) > 5000 then raise exception 'too many imported questions'; end if;

  if exists (select 1 from jsonb_array_elements(p_items) as e where jsonb_typeof(e) <> 'object') then
    raise exception 'every imported item must be an object';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e
    where coalesce(e->>'source_exam','') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
       or coalesce(e->>'question_number','') !~ '^[0-9]{1,3}$'
       or (e->>'category') not in ('文字・語彙','文法','読解','聴解')
       or length(coalesce(e->>'subtype','')) > 120
       or length(coalesce(e->>'page','')) > 50
       or coalesce(e->>'page','') ~ '[<>]'
       or length(coalesce(e->>'stem','')) < 1
       or length(coalesce(e->>'stem','')) > 10000
       or length(coalesce(e->>'context','')) > 50000
       or length(coalesce(e->>'passage','')) > 100000
       or coalesce(e->>'user_answer','') !~ '^[1-4]$'
       or coalesce(e->>'correct_answer','') !~ '^[1-4]$'
       or length(coalesce(e->>'explanation','')) < 1
       or length(coalesce(e->>'explanation','')) > 20000
       or length(coalesce(e->>'wrong_reason','')) < 1
       or length(coalesce(e->>'wrong_reason','')) > 20000
       or length(coalesce(e->>'key_point','')) > 5000
       or length(coalesce(e->>'source_note','')) > 1000
  ) then raise exception 'one or more imported fields are invalid'; end if;

  if exists (select 1 from jsonb_array_elements(p_items) as e where jsonb_typeof(e->'options') <> 'array' or (jsonb_array_length(e->'options') <> 4
      and not (e->>'category' = '聴解' and jsonb_array_length(e->'options') = 3))) then
    raise exception 'invalid option count';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e, jsonb_array_elements(e->'options') as opt
    where jsonb_typeof(opt) <> 'string' or length(opt #>> '{}') < 1 or length(opt #>> '{}') > 2000
  ) then raise exception 'one or more options are invalid'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) as e where jsonb_typeof(e->'option_explanations') <> 'array' or jsonb_array_length(e->'option_explanations') <> jsonb_array_length(e->'options')) then
    raise exception 'option explanation count mismatch';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e, jsonb_array_elements(e->'option_explanations') as x
    where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 10000
  ) then raise exception 'one or more option explanations are invalid'; end if;

  delete from public.wrong_answers where user_id = v_user_id;

  insert into public.wrong_answers (
    user_id, source_exam, question_number, category, subtype, page,
    stem, context, passage, options, option_explanations, user_answer, correct_answer,
    explanation, wrong_reason, key_point, source_note,
    review_step, review_count, last_result, mastered, next_review_at
  )
  select
    v_user_id, x.source_exam, x.question_number, x.category,
    nullif(x.subtype,''), nullif(x.page,''), x.stem, nullif(x.context,''), nullif(x.passage,''),
    x.options, x.option_explanations, x.user_answer, x.correct_answer,
    x.explanation, x.wrong_reason, nullif(x.key_point,''), nullif(x.source_note,''),
    coalesce(x.review_step,0), coalesce(x.review_count,0), x.last_result,
    coalesce(x.mastered,false), coalesce(x.next_review_at,current_date)
  from jsonb_to_recordset(p_items) as x(
    source_exam text, question_number integer, category text, subtype text, page text,
    stem text, context text, passage text, options jsonb, option_explanations jsonb,
    user_answer integer, correct_answer integer,
    explanation text, wrong_reason text, key_point text, source_note text,
    review_step integer, review_count integer, last_result text, mastered boolean,
    next_review_at date
  );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.replace_wrong_answers(jsonb) from public;
revoke execute on function public.replace_wrong_answers(jsonb) from anon;
grant execute on function public.replace_wrong_answers(jsonb) to authenticated;

-- An account can start practicing before opening the notebook for the first time.
create or replace function public.initialize_wrong_answers_exam(
  p_source_exam text,
  p_seed_version integer,
  p_items jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if coalesce(p_source_exam,'') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'invalid source exam'; end if;
  if p_seed_version is null or p_seed_version < 1 then raise exception 'invalid seed version'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'seed payload must be an array'; end if;
  if jsonb_array_length(p_items) < 1 then raise exception 'seed payload cannot be empty'; end if;
  if jsonb_array_length(p_items) > 2000 then raise exception 'too many seed questions'; end if;

  insert into public.user_seed_state (user_id, source_exam, seed_version)
  values (v_user_id, p_source_exam, p_seed_version)
  on conflict (user_id, source_exam) do nothing;
  if not found then return false; end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) as e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'source_exam','') <> p_source_exam
       or coalesce(e->>'question_number','') !~ '^[0-9]{1,3}$'
       or (e->>'category') not in ('文字・語彙','文法','読解')
       or length(coalesce(e->>'subtype','')) > 120
       or length(coalesce(e->>'page','')) > 50
       or coalesce(e->>'page','') ~ '[<>]'
       or length(coalesce(e->>'stem','')) < 1
       or length(coalesce(e->>'stem','')) > 10000
       or length(coalesce(e->>'context','')) > 50000
       or length(coalesce(e->>'passage','')) > 100000
       or coalesce(e->>'user_answer','') !~ '^[1-4]$'
       or coalesce(e->>'correct_answer','') !~ '^[1-4]$'
       or length(coalesce(e->>'explanation','')) < 1
       or length(coalesce(e->>'explanation','')) > 20000
       or length(coalesce(e->>'wrong_reason','')) < 1
       or length(coalesce(e->>'wrong_reason','')) > 20000
       or length(coalesce(e->>'key_point','')) > 5000
       or length(coalesce(e->>'source_note','')) > 1000
  ) then raise exception 'one or more seed fields are invalid'; end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) as e
    where jsonb_typeof(e->'options') <> 'array'
       or jsonb_array_length(e->'options') <> 4
       or jsonb_typeof(e->'option_explanations') <> 'array'
       or jsonb_array_length(e->'option_explanations') <> 4
  ) then raise exception 'each seed item must contain exactly four options and explanations'; end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) as e, jsonb_array_elements(e->'options') as opt
    where jsonb_typeof(opt) <> 'string' or length(opt #>> '{}') < 1 or length(opt #>> '{}') > 2000
  ) then raise exception 'one or more seed options are invalid'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e, jsonb_array_elements(e->'option_explanations') as x
    where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 10000
  ) then raise exception 'one or more seed option explanations are invalid'; end if;

  insert into public.wrong_answers (
    user_id, source_exam, question_number, category, subtype, page,
    stem, context, passage, options, option_explanations, user_answer, correct_answer,
    explanation, wrong_reason, key_point, source_note,
    review_step, review_count, last_result, mastered, next_review_at
  )
  select
    v_user_id, x.source_exam, x.question_number, x.category,
    nullif(x.subtype,''), nullif(x.page,''), x.stem, nullif(x.context,''), nullif(x.passage,''),
    x.options, x.option_explanations, x.user_answer, x.correct_answer,
    x.explanation, x.wrong_reason, nullif(x.key_point,''), nullif(x.source_note,''),
    coalesce(x.review_step,0), coalesce(x.review_count,0), x.last_result,
    coalesce(x.mastered,false), coalesce(x.next_review_at,current_date)
  from jsonb_to_recordset(p_items) as x(
    source_exam text, question_number integer, category text, subtype text, page text,
    stem text, context text, passage text, options jsonb, option_explanations jsonb,
    user_answer integer, correct_answer integer,
    explanation text, wrong_reason text, key_point text, source_note text,
    review_step integer, review_count integer, last_result text, mastered boolean,
    next_review_at date
  ) on conflict (user_id, source_exam, question_number) do nothing;

  return true;
end;
$$;
