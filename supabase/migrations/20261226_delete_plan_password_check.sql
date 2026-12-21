-- Deleting a planned service asks for a password. Only its bcrypt hash is kept, in the private
-- app_secrets table (name 'delete_plan'); the password itself is never in the code.
-- Set it with: insert into app_secrets (name, value) values ('delete_plan', extensions.crypt('<password>', extensions.gen_salt('bf', 10)))
create or replace function public.check_delete_password(pw text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare stored text;
begin
  if not private.is_admin() then raise exception 'Only an administrator can do this.'; end if;
  select value into stored from public.app_secrets where name = 'delete_plan';
  if stored is null then raise exception 'No delete password is set.'; end if;
  if stored = extensions.crypt(coalesce(pw, ''), stored) then return true; end if;
  perform pg_sleep(1.5); -- slow down guessing
  return false;
end $function$;
revoke all on function public.check_delete_password(text) from public, anon;
grant execute on function public.check_delete_password(text) to authenticated;
