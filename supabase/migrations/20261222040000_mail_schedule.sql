-- When the automatic emails go out. One row per send; the functions claim a row before sending,
-- so a send can never go out twice. Safe to run more than once.
create table if not exists public.mail_jobs (
  name text primary key,
  due timestamptz not null,
  every interval,            -- set for a send that repeats (the weekly email)
  done timestamptz,
  params jsonb not null default '{}'
);
alter table public.mail_jobs enable row level security;
revoke all on public.mail_jobs from public, anon, authenticated;

-- Times are Phoenix (UTC-7, no daylight saving):
--   access    Wed Dec 23, 3:10 PM  app invitations to people in People who have no login yet
--   blockout  Wed Dec 23, 3:15 PM  "which days can't you serve" for the dates and month below
--   requests  Fri Dec 25, 9:01 AM  requests to serve; held back for everyone until then
--   weekly    Mondays, 7:00 PM     one email with the coming week, starting Mon Dec 28
insert into public.mail_jobs (name, due, every, params) values
  ('access',   '2026-12-23 22:10+00', null, '{}'),
  ('blockout', '2026-12-23 22:15+00', null, '{"dates":["2026-12-25","2026-12-27","2026-12-31"],"month":"2027-01"}'),
  ('requests', '2026-12-25 16:01+00', null, '{"month":"2027-01"}'),
  ('weekly',   '2026-12-29 02:00+00', interval '7 days', '{}')
on conflict (name) do nothing;

-- Returns the job's params once it is due, and marks it done (or moves a repeating one to its next date).
create or replace function public.claim_mail_job(job text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare found_params jsonb;
begin
  update public.mail_jobs set
    done = case when every is null then now() else done end,
    due = case when every is null then due
          else due + every * (floor(extract(epoch from now() - due) / extract(epoch from every)) + 1) end
  where name = job and due <= now() and (every is not null or done is null)
  returning params into found_params;
  return found_params;
end $$;
revoke all on function public.claim_mail_job(text) from public, anon, authenticated;
grant execute on function public.claim_mail_job(text) to service_role;

do $$
declare cmd text := $job$
  select net.http_post(
    url := 'https://vjigzlatvnjfwkbxskni.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select value from public.app_secrets where name = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$job$;
begin
  if exists (select from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mail-access', '10 22-23 23 12 *', replace(cmd, 'send-reminders', 'invite-member'));
    perform cron.schedule('mail-blockout', '15 22 23 12 *', cmd);
    perform cron.schedule('mail-requests', '1 16 25 12 *', cmd);
    perform cron.schedule('mail-weekly', '0 2 * * 2', cmd);
  end if;
end $$;
