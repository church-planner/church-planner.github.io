-- The existing December jobs and the weekly trigger remain untouched.
create function private.rotation_dates(anchor_date date)
returns table(period text,blockout timestamptz,nudge timestamptz,release_at timestamptz)
language sql stable set search_path='' as $$
  with m as (select date_trunc('month',anchor_date::timestamp)::date first_day),
  t as (select first_day + 14 + ((6-extract(dow from first_day)::int+7)%7) sat from m)
  select to_char(sat+interval '1 month','YYYY-MM'),
    (sat+time '09:00') at time zone 'America/Phoenix',
    (sat+1+time '18:00') at time zone 'America/Phoenix',
    (sat+2+time '11:00') at time zone 'America/Phoenix' from t
$$;

create function private.rotation_tick() returns void language plpgsql security definer set search_path='' as $$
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
    from (values ('blockout',d.blockout),('nudge',d.nudge),('requests',d.release_at)) x(kind,at_time)
    on conflict(name) do update set due=excluded.due,done=null,params=excluded.params
      where mail_jobs.due<excluded.due;
  end if;
  if exists(select from public.mail_jobs where name='requests' and params->>'month'=d.period)
    then
    perform net.http_post(
      url:='https://vjigzlatvnjfwkbxskni.supabase.co/functions/v1/send-reminders',
      headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_secrets where name='cron')),
      body:='{}'::jsonb,timeout_milliseconds:=120000);
  end if;
end $$;
revoke all on function private.rotation_tick() from public,anon,authenticated;
do $$ begin
  if exists(select from pg_extension where extname='pg_cron') then
    perform cron.schedule('choir-monthly','0 1,16,18 * * *','select private.rotation_tick()');
  end if;
end $$;

-- Reject concurrent edits and duplicate Sunday creation. Any conflict rolls back the batch.
create function public.save_rotation(changes jsonb, roster_versions jsonb, expected_month text)
returns void language plpgsql security definer set search_path='' as $$
declare c jsonb; v jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('choir.rotation'));
  if not exists(select from public.mail_jobs where name='requests' and not paused and params->>'month'=expected_month for share)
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
revoke all on function public.save_rotation(jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.save_rotation(jsonb,jsonb,text) to service_role;
