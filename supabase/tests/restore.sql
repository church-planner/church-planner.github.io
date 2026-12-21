-- Backup and restore exercise on the real database, isolated by a transaction that is always
-- rolled back (it ends by failing on purpose with "RESULT: ..."), so nothing is changed.
-- As an administrator, through the same save function the app uses:
--   1. add three fictional cotisations, 2. take a backup of every record,
--   3. erase everything, 4. restore the backup, 5. compare with the backup.
-- Expected: RESULT: before=N totals_before[1999-01=35,1999-02=10] after_erase=0 erase_refused=0
--           after_restore=N restore_refused=0 differing_records=0 totals_after[1999-01=35,1999-02=10]
do $$
declare adm uuid; res text := ''; n int; t text; backup jsonb; j jsonb;
begin
  select user_id into adm from public.members where role = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;

  perform public.save_records('[
    {"collection":"donations","id":"r1","deleted":false,"data":{"id":"r1","personId":"alex","amount":20,"date":"1999-01-10"}},
    {"collection":"donations","id":"r2","deleted":false,"data":{"id":"r2","personId":"sam","amount":15,"date":"1999-01-12"}},
    {"collection":"donations","id":"r3","deleted":false,"data":{"id":"r3","personId":"alex","amount":10,"date":"1999-02-03"}}]');

  -- the backup: every live record
  select jsonb_agg(jsonb_build_object('collection', collection, 'id', id, 'data', data)) into backup
    from public.records where not deleted;
  res := res || ' before=' || jsonb_array_length(backup);
  select string_agg(month || '=' || total, ',') into t from public.cotisation_totals() where month like '1999%';
  res := res || ' totals_before[' || t || ']';

  -- erase everything
  select public.save_records(jsonb_agg(jsonb_build_object('collection', collection, 'id', id, 'data', data, 'deleted', true, 'base', version)))
    into j from public.records where not deleted;
  select count(*) into n from public.records where not deleted;
  res := res || ' after_erase=' || n;
  select count(*) into n from jsonb_array_elements(j) e where e ->> 'status' <> 'ok';
  res := res || ' erase_refused=' || n;

  -- restore the backup
  select public.save_records(jsonb_agg(b || jsonb_build_object('deleted', false, 'base', r.version)))
    into j from jsonb_array_elements(backup) b
    join public.records r on r.collection = b ->> 'collection' and r.id = b ->> 'id';
  select count(*) into n from public.records where not deleted;
  res := res || ' after_restore=' || n;
  select count(*) into n from jsonb_array_elements(j) e where e ->> 'status' <> 'ok';
  res := res || ' restore_refused=' || n;
  select count(*) into n from jsonb_array_elements(backup) b
    left join public.records r on r.collection = b ->> 'collection' and r.id = b ->> 'id' and not r.deleted
    where r.id is null or r.data <> b -> 'data';
  res := res || ' differing_records=' || n;
  select string_agg(month || '=' || total, ',') into t from public.cotisation_totals() where month like '1999%';
  res := res || ' totals_after[' || t || ']';

  reset role;
  raise exception 'RESULT:%', res;
end $$;
