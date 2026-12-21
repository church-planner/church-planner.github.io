begin;
create table public.member_screenings (
  person_id text primary key,
  steps smallint not null check (steps between 0 and 127 or steps = 255),
  revision uuid not null default gen_random_uuid()
);
alter table public.member_screenings enable row level security;
revoke all on public.member_screenings from public, anon, authenticated;
grant select, insert, update(steps, revision) on public.member_screenings to authenticated;
create policy screening_admin on public.member_screenings for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
commit;
