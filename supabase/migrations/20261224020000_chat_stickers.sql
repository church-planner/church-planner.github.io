-- Media is fetched only for visible messages, never via the shared records sync.
create table private.chat_stickers (
  message_id text primary key,
  media jsonb not null,
  owner_id uuid not null,
  posted timestamptz not null default now()
);
revoke all on private.chat_stickers from public, anon, authenticated;
create index chat_stickers_by_owner on private.chat_stickers(owner_id,posted);

create function public.post_chat_sticker(msg_id text, media jsonb, reply_to text default null)
returns void language plpgsql security definer set search_path='' as $$
declare img text := media->>'image';
begin
  if not private.choir_access() then raise exception 'Not allowed'; end if;
  if media is null or octet_length(media::text)>500000 or img is null
     or img !~ '^data:image/(jpeg|png|gif|webp);base64,[a-zA-Z0-9+/]+=*$'
     or coalesce(media->>'effect','') not in ('clip','bounce','tilt','still','pulse')
     or coalesce(media->>'ms','') !~ '^[0-9]{1,4}$'
     or (media->>'ms')::integer not between 200 and 3000
     or coalesce(jsonb_typeof(media->'caption'),'') <> 'string'
     or length(media->>'caption')>36 then raise exception 'Invalid sticker'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from private.chat_stickers where owner_id=auth.uid() and posted>now()-interval '1 day')>=40
    then raise exception 'Too many stickers'; end if;
  perform public.post_message(msg_id,'[Sticker]',reply_to);
  insert into private.chat_stickers values(msg_id,jsonb_build_object('image',img,'caption',media->>'caption',
    'effect',media->>'effect','ms',(media->>'ms')::integer),auth.uid(),now());
end $$;

create function public.read_chat_sticker(msg_id text) returns jsonb
language sql stable security definer set search_path='' as $$
  select s.media from private.chat_stickers s join public.records r
    on r.collection='messages' and r.id=s.message_id and not r.deleted
    where s.message_id=msg_id and private.choir_access()
$$;
revoke all on function public.post_chat_sticker(text,jsonb,text),public.read_chat_sticker(text) from public,anon;
grant execute on function public.post_chat_sticker(text,jsonb,text),public.read_chat_sticker(text) to authenticated;

create function private.remove_chat_sticker() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.collection='messages' and (tg_op='DELETE' or new.deleted) then
    delete from private.chat_stickers where message_id=old.id;
  end if;
  return null;
end $$;
create trigger remove_chat_sticker after update of deleted or delete on public.records
for each row execute function private.remove_chat_sticker();
