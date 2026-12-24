-- The choir's sticker shelf: one entry for each different sticker posted in the chat, newest first.
-- Only message ids are listed. Each picture is still fetched on its own through read_chat_sticker,
-- and a sticker leaves the shelf when its last message is deleted.
alter table private.chat_stickers add column digest text generated always as (
  md5((media->>'image') || '|' || (media->>'caption') || '|' || (media->>'effect') || '|' || (media->>'ms'))
) stored;
create index chat_stickers_by_digest on private.chat_stickers(digest, posted desc);

create function public.chat_sticker_shelf() returns setof text
language sql stable security definer set search_path='' as $$
  select latest.message_id from (
    select distinct on (s.digest) s.message_id, s.posted
    from private.chat_stickers s join public.records r
      on r.collection='messages' and r.id=s.message_id and not r.deleted
    where private.choir_access()
    order by s.digest, s.posted desc
  ) latest
  order by latest.posted desc
  limit 60
$$;
revoke all on function public.chat_sticker_shelf() from public, anon;
grant execute on function public.chat_sticker_shelf() to authenticated;
