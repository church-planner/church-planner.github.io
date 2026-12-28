-- When an administrator takes a role away from someone, their phone is told.
-- The change log (private.plan_changes) already records the removal; this hands it to the push function.
create or replace function private.tell_role_removed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform net.http_post(
    url:='https://vjigzlatvnjfwkbxskni.supabase.co/functions/v1/push',
    headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_secrets where name='cron')),
    body:=jsonb_build_object('action','removed','change',new.id),timeout_milliseconds:=20000);
  return new;
exception when others then
  -- A notification must never stop a service from being saved.
  return new;
end $$;
revoke all on function private.tell_role_removed() from public, anon, authenticated;

drop trigger if exists tell_role_removed on private.plan_changes;
-- Only removals made by a signed-in person: the automatic schedule only drops requests nobody was sent.
create trigger tell_role_removed after insert on private.plan_changes
  for each row when (new.action='removed' and new.actor is not null) execute function private.tell_role_removed();

-- The push function reads one change. Server only.
create or replace function public.plan_change(change bigint)
returns table(plan_id text, actor uuid, person_id text, role text, at timestamptz)
language sql stable security definer set search_path='' as $$
  select c.plan_id, c.actor, c.person_id, c.role, c.at from private.plan_changes c where c.id=change and c.action='removed'
$$;
revoke all on function public.plan_change(bigint) from public, anon, authenticated;
grant execute on function public.plan_change(bigint) to service_role;
