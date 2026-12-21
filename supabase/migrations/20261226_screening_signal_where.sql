-- The API roles refuse an UPDATE with no WHERE clause, so every screening function that
-- refreshes the one-row signal table failed with "UPDATE requires a WHERE clause".
-- Same statement, with an explicit "where true"; nothing else in the functions changes.
do $$
declare f record;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','private') and p.prokind = 'f'
      and pg_get_functiondef(p.oid) like '%update public.screening_signal set token=gen_random_uuid();%'
  loop
    execute replace(pg_get_functiondef(f.oid),
      'update public.screening_signal set token=gen_random_uuid();',
      'update public.screening_signal set token=gen_random_uuid() where true;');
  end loop;
end $$;
