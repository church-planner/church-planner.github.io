-- Individual cotisations are for administrators only. Members get collective monthly totals and nothing else.
drop policy if exists "members read records" on public.records;
create policy "members read records, cotisations admin only" on public.records
  for select to authenticated
  using (case when collection = 'donations' then (select private.is_admin()) else (select private.is_member()) end);

create or replace function public.cotisation_totals()
returns table (month text, total numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Not allowed'; end if;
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
