-- Who has read the choir chat: one row per login, the last moment they had the chat open.
create table if not exists private.chat_reads (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now()
);
revoke all on private.chat_reads from public, anon, authenticated;

create or replace function public.mark_chat_read() returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.choir_access() then raise exception 'Not allowed'; end if;
  insert into private.chat_reads(user_id) values (auth.uid())
    on conflict(user_id) do update set seen_at=now();
end $$;

-- Only people who can read the chat can see who read it.
create or replace function public.chat_reads()
returns table(user_id uuid, person_id text, seen_at timestamptz)
language sql stable security definer set search_path='' as $$
  select c.user_id, p.id, c.seen_at
  from private.chat_reads c
  join public.members m on m.user_id=c.user_id
  join public.records p on p.collection='people' and not p.deleted
    and lower(trim(p.data->>'email'))=nullif(lower(trim(m.email::text)),'')
  where private.choir_access()
$$;
revoke all on function public.mark_chat_read(), public.chat_reads() from public, anon;
grant execute on function public.mark_chat_read(), public.chat_reads() to authenticated;
