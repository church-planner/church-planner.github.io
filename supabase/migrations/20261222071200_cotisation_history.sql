-- Audit only changes from deployment onward, with the existing admin boundary.
create table private.cotisation_changes(
 seq bigint generated always as identity primary key,
 changed_at timestamptz not null default now(), actor uuid,
 person text, period text, previous_amount numeric, new_amount numeric
);
revoke all on private.cotisation_changes from public,anon,authenticated;
create function private.audit_cotisation() returns trigger language plpgsql security definer set search_path='' as $$
declare before_row jsonb; after_row jsonb;
begin
  if tg_op<>'INSERT' and old.collection='donations' and not old.deleted then before_row:=old.data; end if;
  if tg_op<>'DELETE' and new.collection='donations' and not new.deleted then after_row:=new.data; end if;
  if before_row is not distinct from after_row then return null; end if;
  if before_row is not null and (after_row is null or before_row->>'personId' is distinct from after_row->>'personId'
     or left(before_row->>'date',7) is distinct from left(after_row->>'date',7)) then
    insert into private.cotisation_changes(actor,person,period,previous_amount)
      values(auth.uid(),before_row->>'personId',left(before_row->>'date',7),(before_row->>'amount')::numeric);
    before_row:=null;
  end if;
  if after_row is not null and before_row->>'amount' is distinct from after_row->>'amount' then
    insert into private.cotisation_changes(actor,person,period,previous_amount,new_amount)
      values(auth.uid(),after_row->>'personId',left(after_row->>'date',7),(before_row->>'amount')::numeric,(after_row->>'amount')::numeric);
  end if;
  return null;
end $$;
create trigger audit_cotisation after insert or update or delete on public.records
for each row execute function private.audit_cotisation();
create function public.cotisation_history(period_key text)
returns table(at_time timestamptz,editor text,person_id text,prior numeric,amount numeric)
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_admin() then raise exception 'Admin only'; end if;
 return query select h.changed_at,coalesce(m.email::text,h.actor::text),h.person,h.previous_amount,h.new_amount
   from private.cotisation_changes h left join public.members m on h.actor=m.user_id
   where h.period=period_key order by h.seq desc limit 100;
end $$;
revoke all on function public.cotisation_history(text) from public,anon;
grant execute on function public.cotisation_history(text) to authenticated;
