-- Keep the existing schedule and secrets. Fresh installations need the mail job table.
create table if not exists public.mail_jobs(
  name text primary key, due timestamptz not null, every interval, done timestamptz,
  params jsonb not null default '{}'
);
alter table public.mail_jobs add column if not exists paused boolean not null default false;
alter table public.mail_jobs enable row level security;
revoke all on public.mail_jobs from public, anon, authenticated;
grant select, update on public.mail_jobs to service_role;

-- Never store message bodies, passwords or invite links in the ledger.
create table public.mail_attempts(
  id uuid primary key default gen_random_uuid(),
  job text not null references public.mail_jobs(name),
  batch text not null, recipient text not null, started timestamptz not null default now(),
  state text not null default 'sending' check(state in ('sending','accepted','failed','unknown','retry')),
  unique(job,batch,recipient)
);
alter table public.mail_attempts enable row level security;
revoke all on public.mail_attempts from public,anon,authenticated;
grant select,insert,update on public.mail_attempts to service_role;

create or replace function public.mail_controls(action text default 'list', target text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Admin only'; end if;
  if action in ('pause','resume') then
    update public.mail_jobs set paused=(action='pause') where name=target;
    if not found then raise exception 'Unknown job'; end if;
  elsif action='retry' then
    update public.mail_attempts a set state='retry'
      where a.id=target::uuid and a.state='failed' and a.job in ('weekly','blockout','requests')
        and started>now()-interval '24 hours'
        and exists(select from public.mail_jobs j where j.name=a.job and not j.paused);
    if not found then raise exception 'Retry unavailable'; end if;
  elsif action is distinct from 'list' then raise exception 'Unknown action';
  end if;
  return jsonb_build_object(
    'jobs',(select coalesce(jsonb_agg(jsonb_build_object('name',name,'due',due,'done',done,'paused',paused) order by due),'[]') from public.mail_jobs),
    'history',(select coalesce(jsonb_agg(x),'[]') from
      (select id,job,recipient,state,started from public.mail_attempts order by started desc limit 100) x));
end $$;
revoke all on function public.mail_controls(text,text) from public,anon;
grant execute on function public.mail_controls(text,text) to authenticated;

-- Claim before SMTP. Failed deliveries require deliberate approval. Never retry uncertain delivery.
create function public.reserve_mail(kind text, cycle text, address text)
returns uuid language plpgsql security definer set search_path='' as $$
declare ticket uuid;
begin
  if not exists(select from public.mail_jobs where name=kind and not paused for share) then return null; end if;
  insert into public.mail_attempts(job,batch,recipient) values(kind,cycle,lower(trim(address)))
  on conflict(job,batch,recipient) do update set state='sending',started=now()
    where mail_attempts.state='retry' and mail_attempts.started>now()-interval '24 hours'
  returning id into ticket;
  return ticket;
end $$;
revoke all on function public.reserve_mail(text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_mail(text,text,text) to service_role;

create or replace function public.claim_mail_job(job text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p jsonb;
begin
  update public.mail_jobs set
    done=case when every is null then now() else done end,
    due=case when every is null then due
      else due + every * (floor(extract(epoch from now()-due)/extract(epoch from every))+1) end
  where name=job and not paused and due<=now() and (every is not null or done is null)
  returning params into p;
  return p;
end $$;
revoke all on function public.claim_mail_job(text) from public,anon,authenticated;
grant execute on function public.claim_mail_job(text) to service_role;
