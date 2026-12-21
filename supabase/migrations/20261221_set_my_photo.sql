-- A member sets or clears the photo on their own entry in People (matched by email), nothing else.
create or replace function public.set_my_photo(photo text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare my_email text; n integer; clean text := coalesce(photo, '');
begin
  if not private.is_member() then raise exception 'Not allowed'; end if;
  if clean <> '' and (length(clean) > 80000 or clean !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$') then raise exception 'Invalid photo'; end if;
  select nullif(lower(trim(m.email)), '') into my_email from public.members m where m.user_id = auth.uid();
  if my_email is null then raise exception 'Your account has no email'; end if;
  update public.records r set data = jsonb_set(r.data, '{photo}', to_jsonb(clean))
    where r.collection = 'people' and not r.deleted and lower(trim(r.data ->> 'email')) = my_email;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Your email is not on anyone in People yet. Ask an administrator to add it.'; end if;
end $function$;
revoke all on function public.set_my_photo(text) from public, anon;
grant execute on function public.set_my_photo(text) to authenticated;
