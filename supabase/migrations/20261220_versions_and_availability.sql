-- Applied to the live project on 2026-12-20 (migration "versions_and_availability").
-- supabase/tests/permissions.sql checks the behaviour end to end.

-- Every record carries a version that goes up by one on each change.
alter table public.records add column if not exists version integer not null default 1;

create or replace function private.bump_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  return new;
end $$;
drop trigger if exists bump_version on public.records;
create trigger bump_version before update on public.records
  for each row execute function private.bump_version();

-- Saves a batch of edits. An edit is applied only if the record is still at the version the
-- editor last saw; otherwise nothing is overwritten and the current record is returned instead.
-- Runs with the caller's rights, so the row-level rules on `records` still apply.
create or replace function public.save_records(rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r jsonb; cur public.records%rowtype; out_rows jsonb := '[]'::jsonb; v integer;
begin
  if not private.is_admin() then raise exception 'Only an administrator can change records'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 2000 then raise exception 'Invalid request'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    select * into cur from public.records
      where collection = r ->> 'collection' and id = r ->> 'id' for update;
    if not found then
      insert into public.records (collection, id, data, deleted)
        values (r ->> 'collection', r ->> 'id', r -> 'data', coalesce((r ->> 'deleted')::boolean, false));
      out_rows := out_rows || jsonb_build_object('collection', r ->> 'collection', 'id', r ->> 'id', 'status', 'ok', 'version', 1);
    elsif (r ->> 'base')::integer is not distinct from cur.version
       or (cur.data = r -> 'data' and cur.deleted = coalesce((r ->> 'deleted')::boolean, false)) then
      update public.records set data = r -> 'data', deleted = coalesce((r ->> 'deleted')::boolean, false)
        where collection = cur.collection and id = cur.id returning version into v;
      out_rows := out_rows || jsonb_build_object('collection', cur.collection, 'id', cur.id, 'status', 'ok', 'version', v);
    else
      out_rows := out_rows || jsonb_build_object('collection', cur.collection, 'id', cur.id, 'status', 'conflict',
        'version', cur.version, 'data', cur.data, 'deleted', cur.deleted);
    end if;
  end loop;
  return out_rows;
end $$;
revoke all on function public.save_records(jsonb) from public, anon;
grant execute on function public.save_records(jsonb) to authenticated;

-- A member sets the days they cannot serve, on their own entry in People and nowhere else.
create or replace function public.set_my_unavailable(dates text[])
returns void language plpgsql security definer set search_path = '' as $$
declare my_email text; clean jsonb; n integer;
begin
  if not private.is_member() then raise exception 'Not allowed'; end if;
  if coalesce(array_length(dates, 1), 0) > 120 then raise exception 'Too many dates'; end if;
  if exists (select 1 from unnest(dates) d where d !~ '^\d{4}-\d{2}-\d{2}$') then raise exception 'Invalid date'; end if;
  select nullif(lower(trim(m.email)), '') into my_email from public.members m where m.user_id = auth.uid();
  if my_email is null then raise exception 'Your account has no email'; end if;
  select coalesce(jsonb_agg(d order by d), '[]'::jsonb) into clean from (select distinct d from unnest(dates) d) s;
  update public.records r set data = jsonb_set(r.data, '{unavailable}', clean)
    where r.collection = 'people' and not r.deleted and lower(trim(r.data ->> 'email')) = my_email;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Your email is not on anyone in People yet. Ask an administrator to add it.'; end if;
end $$;
revoke all on function public.set_my_unavailable(text[]) from public, anon;
grant execute on function public.set_my_unavailable(text[]) to authenticated;
