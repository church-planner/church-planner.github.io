-- AVL joins the band and the singers: its members see the whole app, chat and contributions included.
create or replace function private.choir_access() returns boolean
language sql stable security definer set search_path='' as $$
  select private.is_member() and exists (
    select 1 from public.members m
    join public.records p on p.collection='people' and not p.deleted
      and lower(trim(p.data->>'email'))=nullif(lower(trim(m.email::text)),'')
    join public.records g on g.collection='groups' and not g.deleted
      and (g.data->'memberIds') @> jsonb_build_array(p.id)
    where m.user_id=auth.uid() and p.data->>'status'='member'
      and lower(trim(g.data->>'name')) in ('band','singer','singers','vocals','avl')
  )
$$;
