-- Private calendar subscription links. One secret token per member; nobody can read the table directly.
create table if not exists public.calendar_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);
alter table public.calendar_tokens enable row level security;
revoke all on public.calendar_tokens from anon, authenticated;

-- Returns the caller's token, creating it the first time. reset => true replaces it, which cuts off the old link.
create or replace function public.my_calendar_token(reset boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not private.is_member() then raise exception 'Not allowed'; end if;
  if reset then delete from public.calendar_tokens where user_id = auth.uid(); end if;
  select c.token into t from public.calendar_tokens c where c.user_id = auth.uid();
  if t is null then
    t := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into public.calendar_tokens (user_id, token) values (auth.uid(), t);
  end if;
  return t;
end $$;
revoke all on function public.my_calendar_token(boolean) from public, anon;
grant execute on function public.my_calendar_token(boolean) to authenticated;
