
-- Kids check-in. Children's records live apart from the choir's shared `records` table:
-- only people given kids access can read or write them, whatever their role in the planner.

create table private.kids_access (
  user_id uuid primary key,
  level text not null check (level in ('director', 'volunteer')),
  granted_by uuid,
  granted_at timestamptz not null default now()
);
alter table private.kids_access enable row level security;
revoke all on private.kids_access from public, anon, authenticated;

-- 'director' runs the ministry (rooms, services, deleting families); 'volunteer' checks children in and out.
-- Access ends by itself when the person stops being a member of the planner.
create function private.kids_level(who uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.level from private.kids_access a
    join public.members m using (user_id)
    where a.user_id = who and m.role in ('admin', 'staff')), 'none')
$$;
revoke execute on function private.kids_level(uuid) from public, anon;
grant execute on function private.kids_level(uuid) to authenticated;

create table public.kids_records (
  collection text not null check (collection in ('families', 'checkins', 'settings')),
  id text not null check (length(id) between 1 and 80),
  data jsonb not null check (octet_length(data::text) < 20000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (collection, id)
);
create index kids_checkins_by_date on public.kids_records ((data ->> 'date')) where collection = 'checkins';
alter table public.kids_records enable row level security;
revoke all on public.kids_records from public, anon, authenticated;
grant select, insert, update, delete on public.kids_records to authenticated;

create policy kids_read on public.kids_records for select to authenticated
  using ((select private.kids_level((select auth.uid()))) <> 'none');
create policy kids_add on public.kids_records for insert to authenticated
  with check (case (select private.kids_level((select auth.uid())))
    when 'director' then true when 'volunteer' then collection <> 'settings' else false end);
create policy kids_change on public.kids_records for update to authenticated
  using (case (select private.kids_level((select auth.uid())))
    when 'director' then true when 'volunteer' then collection <> 'settings' else false end)
  with check (case (select private.kids_level((select auth.uid())))
    when 'director' then true when 'volunteer' then collection <> 'settings' else false end);
create policy kids_remove on public.kids_records for delete to authenticated
  using ((select private.kids_level((select auth.uid()))) = 'director');

create function private.kids_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger kids_stamp before insert or update on public.kids_records
for each row execute function private.kids_stamp();

-- Who has kids access. The director and the planner's administrators can change it;
-- everyone else only learns their own level. There is always at least one director.
create function public.kids_access(target uuid default null, choice text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lvl text;
  boss boolean;
  people jsonb;
begin
  if me is null then raise exception 'Denied'; end if;
  lvl := private.kids_level(me);
  boss := lvl = 'director' or exists (select 1 from public.members where user_id = me and role = 'admin');
  if target is not null then
    perform pg_advisory_xact_lock(18489233);
    if not boss or choice is null or choice not in ('none', 'volunteer', 'director') then raise exception 'Denied'; end if;
    if not exists (select 1 from public.members where user_id = target and role in ('admin', 'staff')) then
      raise exception 'Unavailable';
    end if;
    if choice <> 'director' and private.kids_level(target) = 'director' and
      (select count(*) from private.kids_access a join public.members m using (user_id)
        where a.level = 'director' and m.role in ('admin', 'staff')) <= 1 then
      raise exception 'LastDirector';
    end if;
    if choice = 'none' then
      delete from private.kids_access where user_id = target;
    else
      insert into private.kids_access (user_id, level, granted_by) values (target, choice, me)
        on conflict (user_id) do update set level = excluded.level, granted_by = me, granted_at = now();
    end if;
    lvl := private.kids_level(me);
  end if;
  if boss then
    select jsonb_agg(jsonb_build_object(
        'id', m.user_id, 'email', m.email, 'level', private.kids_level(m.user_id),
        'name', (select trim(concat(r.data ->> 'firstName', ' ', r.data ->> 'lastName')) from public.records r
          where r.collection = 'people' and not r.deleted and lower(r.data ->> 'email') = lower(m.email) limit 1))
      order by m.email) into people
    from public.members m where m.role in ('admin', 'staff');
  end if;
  return jsonb_build_object('level', lvl, 'manage', boss, 'people', coalesce(people, '[]'::jsonb));
end $$;
revoke execute on function public.kids_access(uuid, text) from public, anon;
grant execute on function public.kids_access(uuid, text) to authenticated;
