-- Audition requests sent from the public form (#/audition). Only admins can read or change them;
-- the public can only add one, through submit_audition, which validates and rate-limits.
-- Applied to the project on 2026-12-21; see the database for the full definition of
-- public.auditions (RLS: admins select/update/delete, no direct insert) and
-- public.submit_audition(first_name, last_name, email, phone, voice, instrument, experience, link, note),
-- granted to anon and authenticated, limited to 2 requests per email and 40 in total per day.

-- Row level security decides which rows; the role still needs the table privilege itself.
alter table public.auditions add column if not exists notified_at timestamptz;
grant select, update, delete on public.auditions to authenticated;
grant all on public.auditions to service_role;
