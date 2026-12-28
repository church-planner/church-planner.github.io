-- Who changed a service: every assignment given, removed or answered, and every edit, with the login that did it.
create table if not exists private.plan_changes (
  id bigint generated always as identity primary key,
  plan_id text not null,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  person_id text,
  role text,
  detail text
);
create index if not exists plan_changes_by_plan on private.plan_changes(plan_id, at desc);
revoke all on private.plan_changes from public, anon, authenticated;

create or replace function private.log_plan_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  olda jsonb := '[]'::jsonb;
  newa jsonb := '[]'::jsonb;
  k text; changed text[] := '{}';
begin
  if tg_op='UPDATE' and jsonb_typeof(old.data->'assignments')='array' then olda := old.data->'assignments'; end if;
  if jsonb_typeof(new.data->'assignments')='array' then newa := new.data->'assignments'; end if;
  if tg_op='UPDATE' and new.deleted and not old.deleted then
    insert into private.plan_changes(plan_id,actor,action) values(new.id,who,'deleted');
    return new;
  end if;
  if new.deleted then return new; end if;
  if tg_op='INSERT' or (tg_op='UPDATE' and old.deleted) then
    insert into private.plan_changes(plan_id,actor,action) values(new.id,who,'created');
  end if;
  -- Roles given: a new assignment, or an existing one handed to someone else or renamed.
  insert into private.plan_changes(plan_id,actor,action,person_id,role)
    select new.id,who,'assigned',n->>'personId',n->>'position'
    from jsonb_array_elements(newa) n
    left join jsonb_array_elements(olda) o on o->>'id'=n->>'id'
    where o is null or o->>'personId' is distinct from n->>'personId' or o->>'position' is distinct from n->>'position';
  -- Roles taken away.
  insert into private.plan_changes(plan_id,actor,action,person_id,role)
    select new.id,who,'removed',o->>'personId',o->>'position'
    from jsonb_array_elements(olda) o
    left join jsonb_array_elements(newa) n on n->>'id'=o->>'id'
    where n is null or n->>'personId' is distinct from o->>'personId';
  -- Answers: accepted, declined, or set back to waiting.
  insert into private.plan_changes(plan_id,actor,action,person_id,role)
    select new.id,who,case n->>'status' when 'confirmed' then 'accepted' when 'declined' then 'declined' else 'reset' end,n->>'personId',n->>'position'
    from jsonb_array_elements(newa) n
    join jsonb_array_elements(olda) o on o->>'id'=n->>'id' and o->>'personId'=n->>'personId'
    where o->>'status' is distinct from n->>'status';
  if tg_op='UPDATE' and not old.deleted then
    foreach k in array array['title','date','time','endTime','callTime','items','times','series'] loop
      if old.data->k is distinct from new.data->k then changed := changed || k; end if;
    end loop;
    if array_length(changed,1) > 0 then
      insert into private.plan_changes(plan_id,actor,action,detail) values(new.id,who,'edited',array_to_string(changed,','));
    end if;
  end if;
  return new;
exception when others then
  -- Keeping a history must never stop a service from being saved.
  return new;
end $$;
revoke all on function private.log_plan_change() from public, anon, authenticated;

drop trigger if exists log_plan_change on public.records;
create trigger log_plan_change after insert or update on public.records
  for each row when (new.collection='plans') execute function private.log_plan_change();

-- Administrators read a service's history, with each login shown as the person's name.
create or replace function public.plan_history(plan text)
returns table(at timestamptz, by_name text, action text, person_id text, role text, detail text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Admin only'; end if;
  return query
    select c.at,
      coalesce((select trim(concat(p.data->>'firstName',' ',p.data->>'lastName')) from public.records p
        where p.collection='people' and not p.deleted
          and lower(trim(p.data->>'email'))=nullif(lower(trim(m.email::text)),'') limit 1), m.email::text),
      c.action, c.person_id, c.role, c.detail
    from private.plan_changes c left join public.members m on m.user_id=c.actor
    where c.plan_id=plan order by c.at desc, c.id desc limit 200;
end $$;
revoke all on function public.plan_history(text) from public, anon;
grant execute on function public.plan_history(text) to authenticated;
