-- No messages, changes to current job dates or edits to existing assignments.
create table public.month_replies(
  person_id text not null, period text not null, account uuid not null,
  replied_at timestamptz not null default now(), primary key(person_id,period)
);
alter table public.month_replies enable row level security;
revoke all on public.month_replies from public,anon,authenticated;
grant select on public.month_replies to service_role;

-- Record the month separately from the list of dates. An empty list can be an explicit yes.
create function public.my_month(period_key text, confirm_reply boolean default false, expected_days text[] default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare pid text; days jsonb;
begin
  if not private.is_member() or period_key !~ '^[0-9]{4}-(0[1-9]|1[012])$' then raise exception 'Invalid reply'; end if;
  select r.id,coalesce(r.data->'unavailable','[]'::jsonb) into strict pid,days
    from public.records r join public.members m on lower(trim(m.email))=lower(trim(r.data->>'email'))
    where r.collection='people' and not r.deleted and m.user_id=auth.uid() and trim(m.email)<>''
      and r.data->>'status'<>'inactive' for share of r;
  if confirm_reply then
    if expected_days is null or not (days @> to_jsonb(expected_days) and days <@ to_jsonb(expected_days))
      then raise exception 'Days changed. Refresh before confirming.'; end if;
    insert into public.month_replies(person_id,period,account) values(pid,period_key,auth.uid())
      on conflict(person_id,period) do update set account=excluded.account,replied_at=now();
  end if;
  return exists(select from public.month_replies where person_id=pid and period=period_key and account=auth.uid());
end $$;
revoke all on function public.my_month(text,boolean,text[]) from public,anon;
grant execute on function public.my_month(text,boolean,text[]) to authenticated;

create view public.current_month_replies with (security_invoker=true) as
 select a.person_id,a.period from public.month_replies a join public.members m on m.user_id=a.account
 join public.records r on r.collection='people' and not r.deleted and r.id=a.person_id
 and lower(trim(m.email))=lower(trim(r.data->>'email'));
revoke all on public.current_month_replies from public,anon,authenticated;
grant select on public.current_month_replies to service_role;

-- An interrupted batch can be rebuilt from identifiers without retaining message bodies.
alter table public.mail_attempts drop constraint mail_attempts_state_check;
alter table public.mail_attempts add constraint mail_attempts_state_check
 check(state in ('queued','sending','accepted','failed','unknown','retry','cancelled'));
create index mail_pending on public.mail_attempts(started) where state in ('queued','sending','retry');

create function public.queue_mail(kind text, expected_due timestamptz, recipients jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare j public.mail_jobs%rowtype;
begin
  select * into strict j from public.mail_jobs where name=kind for update;
  if j.paused or j.due is distinct from expected_due or j.due>now() then return false; end if;
  if j.done is null then
    if public.claim_mail_job(kind) is null then return false; end if;
  elsif kind <> 'requests' then return false;
  end if;
  insert into public.mail_attempts(job,batch,recipient,state)
    select kind,x.batch,lower(trim(x.address)),'queued'
    from jsonb_to_recordset(recipients) as x(batch text,address text)
    on conflict(job,batch,recipient) do nothing;
  return true;
end $$;
revoke all on function public.queue_mail(text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.queue_mail(text,timestamptz,jsonb) to service_role;

create or replace function public.reserve_mail(kind text,cycle text,address text)
returns uuid language plpgsql security definer set search_path='' as $$
declare ticket uuid;
begin
  if not exists(select from public.mail_jobs where name=kind and not paused and due<=now()
    or (name=kind and not paused and every is not null) for share) then return null; end if;
  -- Protect individual assignment IDs even when a later request has a different bundle.
  if kind='requests' then
    perform pg_advisory_xact_lock(hashtext(lower(trim(address))));
    if exists(select 1 from public.mail_attempts a
      where a.job='requests' and a.recipient=lower(trim(address))
        and a.state in ('sending','unknown','accepted') and a.batch like '[%'
        and a.batch::jsonb ?| array(select jsonb_array_elements_text(cycle::jsonb))) then
      update public.mail_attempts set state='cancelled' where job=kind and batch=cycle
        and recipient=lower(trim(address)) and state in ('queued','retry');
      return null;
    end if;
  end if;
  update public.mail_attempts set state='sending',started=now()
    where job=kind and batch=cycle and recipient=lower(trim(address))
      and state in ('queued','retry') and started>now()-interval '24 hours'
    returning id into ticket;
  return ticket;
end $$;
revoke all on function public.reserve_mail(text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_mail(text,text,text) to service_role;

-- Timeouts may have reached SMTP. They need human review, never blind re-delivery.
create function public.reconcile_mail(kind text, live jsonb, snapshot_time timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.mail_attempts set state='unknown'
    where job=kind and state='sending' and started<now()-interval '15 minutes';
  update public.mail_attempts a set state='cancelled'
    where job=kind and state in ('queued','retry') and started<snapshot_time
      and (started<=now()-interval '24 hours' or not exists(
        select from jsonb_to_recordset(live) x(batch text,address text)
        where x.batch=a.batch and lower(trim(x.address))=a.recipient));
end $$;
revoke all on function public.reconcile_mail(text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.reconcile_mail(text,jsonb,timestamptz) to service_role;

-- Scope the read to upcoming services so years of receipts cannot exhaust the API row limit.
create view public.upcoming_request_receipts with (security_invoker=true) as
  select distinct a->>'id' as assignment_id
  from public.records p cross join lateral jsonb_array_elements(p.data->'assignments') a
  join public.reminders_sent s on s.assignment_id::text=a->>'id' and s.plan_start='request'
  where p.collection='plans' and not p.deleted and p.data->>'date'>=to_char(now() at time zone 'America/Phoenix','YYYY-MM-DD');
revoke all on public.upcoming_request_receipts from public,anon,authenticated;
grant select on public.upcoming_request_receipts to service_role;
create function public.service_receipts()
returns setof text language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Admin only'; end if;
  return query select assignment_id from public.upcoming_request_receipts;
end $$;
revoke all on function public.service_receipts() from public,anon;
grant execute on function public.service_receipts() to authenticated;
