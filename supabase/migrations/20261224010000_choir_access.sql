-- Match the active roster used by monthly rotation. No admin bypass.
create function private.choir_access() returns boolean
language sql stable security definer set search_path='' as $$
  select private.is_member() and exists (
    select 1 from public.members m
    join public.records p on p.collection='people' and not p.deleted
      and lower(trim(p.data->>'email'))=nullif(lower(trim(m.email::text)),'')
    join public.records g on g.collection='groups' and not g.deleted
      and (g.data->'memberIds') @> jsonb_build_array(p.id)
    where m.user_id=auth.uid() and p.data->>'status'='member'
      and lower(trim(g.data->>'name')) in ('band','singer','singers','vocals')
  )
$$;
revoke all on function private.choir_access() from public,anon;
grant execute on function private.choir_access() to authenticated;

create policy choir_records on public.records as restrictive for all to authenticated
using (collection not in ('messages','donations') or
  ((select private.choir_access()) and (collection='messages' or (select private.is_admin()))))
with check (collection not in ('messages','donations') or
  ((select private.choir_access()) and (collection='messages' or (select private.is_admin()))));

-- Community chat. Messages live in `records` (collection 'messages') so they sync like everything else.
-- An eligible member posts through post_message; the author name and time are set by the server, never by the client.
create or replace function public.post_message(msg_id text, body text, reply_to text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare my_email text; author text; clean text; root text; recent integer;
begin
  if not private.choir_access() then raise exception 'Not allowed'; end if;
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
  if not private.choir_access() then raise exception 'Not allowed'; end if;
  update public.records r set deleted = true
    where r.collection = 'messages' and r.id = msg_id and not r.deleted
      and (private.is_admin() or r.data ->> 'uid' = auth.uid()::text);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Not allowed'; end if;
end $$;
revoke all on function public.delete_message(text) from public, anon;
grant execute on function public.delete_message(text) to authenticated;

create or replace function public.cotisation_totals()
returns table (month text, total numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.choir_access() then raise exception 'Not allowed'; end if;
  return query
    select left(r.data ->> 'date', 7), sum((r.data ->> 'amount')::numeric)
    from public.records r
    where r.collection = 'donations' and not r.deleted
      and r.data ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$'
      and r.data ->> 'amount' ~ '^-?\d+(\.\d+)?$'
    group by 1 order by 1;
end $$;
revoke all on function public.cotisation_totals() from public, anon;
grant execute on function public.cotisation_totals() to authenticated;

create or replace function public.cotisation_history(period_key text)
returns table(at_time timestamptz,editor text,person_id text,prior numeric,amount numeric)
language plpgsql security definer set search_path='' as $$
begin
 if not private.choir_access() or not private.is_admin() then raise exception 'Admin only'; end if;
 return query select h.changed_at,coalesce(m.email::text,h.actor::text),h.person,h.previous_amount,h.new_amount
   from private.cotisation_changes h left join public.members m on h.actor=m.user_id
   where h.period=period_key order by h.seq desc limit 100;
end $$;
revoke all on function public.cotisation_history(text) from public,anon;
grant execute on function public.cotisation_history(text) to authenticated;
