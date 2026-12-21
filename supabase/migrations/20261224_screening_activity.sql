begin;
alter table public.member_screenings
  add column held boolean not null default false,
  add column activity jsonb not null default '[]';
grant update(held) on public.member_screenings to authenticated;

create function private.screening_change() returns trigger
language plpgsql set search_path = '' as $$
declare
  prior integer := coalesce(old.steps, 0);
  paused boolean := coalesce(old.held, false);
  delta integer := (prior # new.steps) & 127;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if (prior & 1) = 0 then
    if new.steps <> 1 or new.held <> paused then raise exception 'Consent first'; end if;
  elsif new.held <> paused then
    if new.steps <> (prior & 127) then raise exception 'Separate review decision required'; end if;
  elsif new.steps = 255 then
    if paused or prior <> 127 then raise exception 'Approval blocked'; end if;
  elsif new.steps <> 0 and ((new.steps & 1) = 0 or delta not in (2,4,8,16,32,64) and not (prior = 255 and new.steps = 127)) then
    raise exception 'Invalid checklist change';
  end if;
  new.revision := gen_random_uuid();
  new.activity := jsonb_build_array(jsonb_build_object(
    'at', clock_timestamp(), 'actor', auth.uid(), 'email', auth.jwt()->>'email',
    'before', prior, 'after', new.steps, 'review', case when paused <> new.held then new.held end
  )) || coalesce(old.activity, '[]'::jsonb);
  return new;
end $$;
create trigger screening_change before insert or update on public.member_screenings
for each row execute function private.screening_change();
commit;
