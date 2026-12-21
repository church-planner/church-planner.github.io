-- Community chat. Messages live in `records` (collection 'messages') so they sync like everything else.
-- Any member posts through post_message; the author name and time are set by the server, never by the client.
create or replace function public.post_message(msg_id text, body text, reply_to text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare my_email text; author text; clean text; root text; recent integer;
begin
  if not private.is_member() then raise exception 'Not allowed'; end if;
  if msg_id !~ '^[a-z0-9]{8,40}$' then raise exception 'Invalid message'; end if;
  clean := btrim(coalesce(body, ''), E' \n\r\t');
  if char_length(clean) < 1 or char_length(clean) > 2000 then raise exception 'Message must be 1 to 2000 characters'; end if;
  select count(*) into recent from public.records r
    where r.collection = 'messages' and r.data ->> 'uid' = auth.uid()::text and r.created_at > now() - interval '1 minute';
  if recent >= 10 then raise exception 'Too many messages. Wait a moment.'; end if;
  if reply_to is not null then
    -- Replies hang off the first message of a thread, one level deep.
    select coalesce(nullif(r.data ->> 'replyTo', ''), r.id) into root from public.records r
      where r.collection = 'messages' and r.id = reply_to and not r.deleted;
    if root is null then raise exception 'That message was removed'; end if;
  end if;
  select nullif(lower(trim(m.email)), '') into my_email from public.members m where m.user_id = auth.uid();
  select nullif(trim(coalesce(r.data ->> 'firstName', '') || ' ' || coalesce(r.data ->> 'lastName', '')), '') into author
    from public.records r
    where r.collection = 'people' and not r.deleted and my_email is not null and lower(trim(r.data ->> 'email')) = my_email
    limit 1;
  author := coalesce(author, split_part(coalesce(my_email, 'Member'), '@', 1));
  insert into public.records (collection, id, data, deleted) values ('messages', msg_id, jsonb_strip_nulls(jsonb_build_object(
    'id', msg_id, 'text', clean, 'by', author, 'uid', auth.uid()::text,
    'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'replyTo', root)), false);
end $$;
revoke all on function public.post_message(text, text, text) from public, anon;
grant execute on function public.post_message(text, text, text) to authenticated;

-- A member removes their own message; an administrator can remove any.
create or replace function public.delete_message(msg_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.is_member() then raise exception 'Not allowed'; end if;
  update public.records r set deleted = true
    where r.collection = 'messages' and r.id = msg_id and not r.deleted
      and (private.is_admin() or r.data ->> 'uid' = auth.uid()::text);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Not allowed'; end if;
end $$;
revoke all on function public.delete_message(text) from public, anon;
grant execute on function public.delete_message(text) to authenticated;
