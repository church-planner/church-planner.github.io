-- Fully automatic serving mail.
--   requests  always open: an invitation goes to everyone put on a service, answered or not.
--   remind    always open: a reminder 48 hours before each service to everyone who has not declined.
--   rotation  the monthly release: fills next month's Sundays 48 hours after the days-away email.
-- Monthly cycle (Phoenix): third Friday 6 PM days away, Saturday 6 PM nudge, Sunday 6 PM rotation.

insert into public.mail_jobs(name,due,done,params,paused)
  select 'rotation',
    case when params->>'month'='2027-02' then timestamptz '2027-01-17 18:00-07' else due end,
    done,params,paused
  from public.mail_jobs where name='requests'
  on conflict(name) do nothing;
update public.mail_jobs set due=now(),done=coalesce(done,now()),params='{}' where name='requests';
insert into public.mail_jobs(name,due,done) values('remind',now(),now()) on conflict(name) do nothing;

create or replace function public.queue_mail(kind text, expected_due timestamptz, recipients jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare j public.mail_jobs%rowtype;
begin
  select * into strict j from public.mail_jobs where name=kind for update;
  if j.paused or j.due is distinct from expected_due or j.due>now() then return false; end if;
  if j.done is null then
    if public.claim_mail_job(kind) is null then return false; end if;
  elsif kind not in ('requests','remind') then return false;
  end if;
  insert into public.mail_attempts(job,batch,recipient,state)
    select kind,x.batch,lower(trim(x.address)),'queued'
    from jsonb_to_recordset(recipients) as x(batch text,address text)
    on conflict(job,batch,recipient) do nothing;
  return true;
end $$;

create or replace function private.rotation_dates(anchor_date date)
returns table(period text,blockout timestamptz,nudge timestamptz,release_at timestamptz)
language sql stable set search_path='' as $$
  with m as (select date_trunc('month',anchor_date::timestamp)::date first_day),
  t as (select first_day + 14 + ((5-extract(dow from first_day)::int+7)%7) fri from m)
  select to_char(fri+interval '1 month','YYYY-MM'),
    (fri+time '18:00') at time zone 'America/Phoenix',
    (fri+1+time '18:00') at time zone 'America/Phoenix',
    (fri+2+time '18:00') at time zone 'America/Phoenix' from t
$$;

create or replace function private.rotation_tick() returns void language plpgsql security definer set search_path='' as $$
declare d record;
begin
  select * into d from private.rotation_dates((now() at time zone 'America/Phoenix')::date);
  if d.period<'2027-02' or now()<d.blockout or now()>=d.release_at+interval '1 hour' then return; end if;
  if not (now()<d.blockout+interval '1 hour' or now() between d.nudge and d.nudge+interval '1 hour'
          or now()>=d.release_at) then return; end if;
  if not exists(select from cron.job where jobname='mail-requests' and active) then return; end if;
  if now()<d.blockout+interval '1 hour' then
    insert into public.mail_jobs(name,due,params)
    select x.kind,x.at_time,jsonb_build_object('month',d.period)
    from (values ('blockout',d.blockout),('nudge',d.nudge),('rotation',d.release_at)) x(kind,at_time)
    on conflict(name) do update set due=excluded.due,done=null,params=excluded.params
      where mail_jobs.due<excluded.due or mail_jobs.params->>'month' is distinct from excluded.params->>'month';
  end if;
  if exists(select from public.mail_jobs where name='rotation' and params->>'month'=d.period)
    then
    perform net.http_post(
      url:='https://vjigzlatvnjfwkbxskni.supabase.co/functions/v1/send-reminders',
      headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_secrets where name='cron')),
      body:='{}'::jsonb,timeout_milliseconds:=120000);
  end if;
end $$;
revoke all on function private.rotation_tick() from public,anon,authenticated;

create or replace function public.save_rotation(changes jsonb, roster_versions jsonb, expected_month text)
returns void language plpgsql security definer set search_path='' as $$
declare c jsonb; v jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('choir.rotation'));
  if not exists(select from public.mail_jobs where name='rotation' and not paused and params->>'month'=expected_month for share)
    then raise exception 'Rotation is paused or changed'; end if;
  perform 1 from public.records where collection='people' and not deleted for share;
  select coalesce(jsonb_object_agg(id,version),'{}') into v from public.records where collection='people' and not deleted;
  if v is distinct from roster_versions then raise exception 'Availability changed'; end if;
  for c in select * from jsonb_array_elements(changes) loop
    if left(c->'data'->>'date',7) is distinct from expected_month then raise exception 'Wrong period'; end if;
    if c->>'base' is null then
      if exists(select from public.records where collection='plans' and not deleted and data->>'date'=c->'data'->>'date')
        then raise exception 'Service already exists'; end if;
      insert into public.records(collection,id,data,deleted) values('plans',c->'data'->>'id',c->'data',false);
    else
      update public.records set data=c->'data' where collection='plans' and not deleted
        and id=c->'data'->>'id' and version=(c->>'base')::integer;
      if not found then raise exception 'Service changed'; end if;
    end if;
  end loop;
end $$;
