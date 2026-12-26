-- These two extensions are new on this project. pg_net delivers AFTER commit.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
create table n1_enrichment.cloud_config (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  endpoint text not null check (endpoint ~ '^https://[a-z0-9-]+[.][a-z0-9-]+[.]workers[.]dev/v1/material$'),
  key_id uuid not null,
  max_running integer not null default 3 check(max_running between 1 and 5),
  budget integer not null default 9200 check(budget between 1 and 10000)
);
create table n1_enrichment.deliveries (
  request_id bigint primary key,
  correlation uuid not null unique,
  item_id uuid not null unique,
  item_version timestamptz not null,
  claimed boolean not null default false,
  sent timestamptz not null default clock_timestamp(),
  reserve integer not null
);
create table n1_enrichment.usage_day (
  day date primary key,
  neurons integer not null default 0,
  completed integer not null default 0,
  failed integer not null default 0,
  limited boolean not null default false
);
alter table n1_enrichment.cloud_config enable row level security;
alter table n1_enrichment.deliveries enable row level security;
alter table n1_enrichment.usage_day enable row level security;
revoke all on n1_enrichment.cloud_config,n1_enrichment.deliveries,n1_enrichment.usage_day
  from public, anon, authenticated, service_role;

create function n1_enrichment.dispatch()
returns integer language plpgsql security invoker set search_path='' as $$
declare
  cfg n1_enrichment.cloud_config%rowtype;
  task record;
  packet jsonb;
  nonce uuid;
  secret_text text;
  pending_count integer;
  available integer;
  cost integer;
  submitted integer := 0;
  request_id bigint;
  today date := (clock_timestamp() at time zone 'UTC')::date;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('n1_enrichment.dispatch',0)) then return 0; end if;
  select * into cfg from n1_enrichment.cloud_config where enabled;
  if not found then return 0; end if;
  select count(*),cfg.budget-coalesce(sum(reserve),0) into pending_count,available from n1_enrichment.deliveries;
  if pending_count>=cfg.max_running then return 0; end if;
  available:=available-coalesce((select case when limited then cfg.budget else neurons end from n1_enrichment.usage_day where day=today),0);
  if available<=0 then return 0; end if;
  for task in select d.* from n1_enrichment.due d
    where not exists (select 1 from n1_enrichment.deliveries f where f.item_id=d.id)
    order by d.attempts,d.exam desc,d.qid
  loop
    -- Reserve for the request's maximum output and image token cost.
    cost:=case when task.qid like 'L%' then 2200
               when substr(task.qid,2)::int<=39 then 1100 else 2700 end;
    if cost>available then continue; end if;
    if secret_text is null then
      select decrypted_secret into strict secret_text from vault.decrypted_secrets where id=cfg.key_id;
    end if;
    nonce:=gen_random_uuid();
    -- pg_net receives only a signed, expiring wake-up. No learner or question data.
    packet:=jsonb_build_object('request',nonce,'ts',floor(extract(epoch from clock_timestamp()))::bigint);
    request_id:=net.http_post(url:=cfg.endpoint,body:=packet,
      headers:=jsonb_build_object('Content-Type','application/json','x-n1-signature',
        encode(extensions.hmac(packet::text,secret_text,'sha256'),'hex')),
      timeout_milliseconds:=170000);
    insert into n1_enrichment.deliveries(request_id,correlation,item_id,item_version,reserve)
      values (request_id,nonce,task.id,task.version,cost);
    available:=available-cost;
    submitted:=submitted+1;
    exit when submitted+pending_count>=cfg.max_running;
  end loop;
  return submitted;
end;
$$;


-- Never accept completions in the shared pg_net response table. A worker
-- proves possession of a different, single-delivery credential via TLS.
create function n1_enrichment.settle(f n1_enrichment.deliveries,reply jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  item n1_enrichment.due%rowtype;
  saved boolean:=false;
  retry_reason text:='source';
  units integer:=f.reserve;
begin
  select * into item from n1_enrichment.due where id=f.item_id and version=f.item_version;
  begin
    if reply#>>'{usage,input}' ~ '^[0-9]{1,6}$' and reply#>>'{usage,output}' ~ '^[0-9]{1,6}$' then
      units:=ceil((reply#>>'{usage,input}')::numeric*0.041+(reply#>>'{usage,output}')::numeric*0.291)+10;
    end if;
    retry_reason:=case when reply->>'failure' in ('source','answer','layout') then reply->>'failure' else 'validation' end;
    if item.id is not null and reply->>'failure' is null then
      saved:=n1_enrichment.complete(jsonb_build_object('id',item.id,'version',item.version,
        'exam',item.exam,'chosen',item.chosen,'source',reply->'source','content',reply->'content'));
    end if;
  exception when others then
    saved:=false;
    retry_reason:='validation';
  end;
  if not saved and item.id is not null then
    insert into n1_enrichment.retry as r(item_id,reason,retry_at)
      select item.id,retry_reason,clock_timestamp()+interval '1 minute' where exists(select from public.wrong_answers where id=item.id)
    on conflict (item_id) do update set attempts=r.attempts+1,reason=excluded.reason,
      retry_at=clock_timestamp()+case r.attempts when 1 then interval '5 minutes'
        when 2 then interval '30 minutes' else interval '6 hours' end;
  end if;
  insert into n1_enrichment.usage_day as u(day,neurons,completed,failed,limited)
    values ((f.sent at time zone 'UTC')::date,units,saved::integer,(not saved)::integer,coalesce(reply->>'failure'='quota',false))
    on conflict(day) do update set neurons=u.neurons+excluded.neurons,completed=u.completed+excluded.completed,
      failed=u.failed+excluded.failed,limited=u.limited or excluded.limited;
  delete from n1_enrichment.deliveries where request_id=f.request_id;
  return saved;
end;
$$;

create function n1_enrichment.sweep() returns void
language plpgsql security invoker set search_path='' as $$
declare f n1_enrichment.deliveries;
begin
  for f in select * from n1_enrichment.deliveries where sent<clock_timestamp()-interval '4 minutes' for update skip locked
  loop
    perform n1_enrichment.settle(f,'{"failure":"source"}'::jsonb);
  end loop;
  perform n1_enrichment.dispatch();
end;
$$;

-- No service-role key in Workers. The invoker RPC delegates only to this
-- narrowly-scoped capability, never to general SQL or a browser user id.
create schema n1_cloud_api;
revoke all on schema n1_cloud_api from public,anon,authenticated,service_role;
create function n1_cloud_api.exchange(ticket uuid,proof text,result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f n1_enrichment.deliveries;
  expected text;
  task jsonb;
  saved boolean;
begin
  if proof is null or proof !~ '^[a-f0-9]{64}$' or octet_length(result::text)>256000 then return null; end if;
  select * into f from n1_enrichment.deliveries where correlation=ticket
    and sent>clock_timestamp()-interval '4 minutes' and claimed=(result is not null);
  if not found then return null; end if;
  select encode(extensions.hmac('n1-exchange-v1:'||ticket::text,v.decrypted_secret,'sha256'),'hex')
    into expected from n1_enrichment.cloud_config c join vault.decrypted_secrets v on c.key_id=v.id where c.enabled;
  if expected is null or extensions.digest(proof,'sha256')<>extensions.digest(expected,'sha256') then return null; end if;
  select * into f from n1_enrichment.deliveries where correlation=ticket
    and sent>clock_timestamp()-interval '4 minutes' and claimed=(result is not null) for update;
  if not found then return null; end if;
  if result is null then
    select jsonb_build_object('exam',d.exam,'qid',d.qid,'chosen',d.chosen,'correct',d.correct)
      into task from n1_enrichment.due d where d.id=f.item_id and d.version=f.item_version;
    if task is null then
      delete from n1_enrichment.deliveries where correlation=ticket;
      return null;
    end if;
    update n1_enrichment.deliveries set claimed=true where correlation=ticket;
    return task;
  end if;
  saved:=n1_enrichment.settle(f,result);
  begin
    perform n1_enrichment.dispatch();
  exception when others then
    raise warning 'N1 queue refill postponed (%)',sqlstate;
  end;
  return jsonb_build_object('saved',saved);
end;
$$;
revoke all on function n1_cloud_api.exchange(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant usage on schema n1_cloud_api to anon;
grant execute on function n1_cloud_api.exchange(uuid,text,jsonb) to anon;
create function public.n1_material_exchange(ticket uuid,proof text,result jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select n1_cloud_api.exchange(ticket,proof,result);
$$;
revoke all on function public.n1_material_exchange(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.n1_material_exchange(uuid,text,jsonb) to anon;

create function n1_enrichment.notify_new_mistakes()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select from new_mistakes w join n1_enrichment.learner l on l.user_id=w.user_id
            where w.source_note like '真题练习 · %') then
    perform n1_enrichment.dispatch();
  end if;
  return null;
exception when others then
  -- The durable queue will be retried by cron. Never block a submission.
  raise warning 'N1 dispatch postponed (%)',sqlstate;
  return null;
end;
$$;
revoke execute on all functions in schema n1_enrichment from public,anon,authenticated,service_role;
create trigger n1_notify_practice_insert after insert on public.wrong_answers
  referencing new table as new_mistakes for each statement execute function n1_enrichment.notify_new_mistakes();

-- The insert trigger starts immediately. This job only recovers missed
-- wakeups, expired leases, timeouts and backoff, including quota rollover.
select cron.schedule('n1-material-retry-v1','* * * * *',
  $cron$select n1_enrichment.sweep();$cron$);
