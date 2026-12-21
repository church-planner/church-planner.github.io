-- Live permission check. Run it in the Supabase SQL editor (or through the Supabase connector).
-- It creates fictional accounts and entries, tests what each kind of account can do, and then
-- deliberately fails with "RESULT: ..." so that EVERYTHING it created is rolled back.
-- Expected result is at the bottom of this file.
do $$
declare adm uuid; res text := ''; n int; t text; j jsonb;
begin
  select user_id into adm from public.members where role = 'admin' limit 1;
  insert into auth.users (id, email, aud, role) values
    ('00000000-0000-0000-0000-0000000000a1', 'member1@test.invalid', 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-0000000000a3', 'member2@test.invalid', 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-0000000000a2', 'pending@test.invalid', 'authenticated', 'authenticated');
  insert into public.members (user_id, email, role) values
    ('00000000-0000-0000-0000-0000000000a1', 'member1@test.invalid', 'staff'),
    ('00000000-0000-0000-0000-0000000000a3', 'member2@test.invalid', 'staff'),
    ('00000000-0000-0000-0000-0000000000a2', 'pending@test.invalid', 'pending');
  insert into public.records (collection, id, data) values
    ('donations', 't1', '{"id":"t1","personId":"alex","amount":20,"date":"1999-01-10"}'),
    ('donations', 't2', '{"id":"t2","personId":"sam","amount":15,"date":"1999-01-12"}'),
    ('donations', 't3', '{"id":"t3","personId":"alex","amount":10,"date":"1999-02-03"}'),
    ('people', 'tp1', '{"id":"tp1","firstName":"Test","email":"member1@test.invalid"}'),
    ('people', 'tp2', '{"id":"tp2","firstName":"Other","email":"member2@test.invalid"}');

  -- ===== two approved members =====
  foreach t in array array['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    set local role authenticated;
    select count(*) into n from public.records where collection = 'donations';
    res := res || ' member_sees_entries=' || n;
    select string_agg(month || '=' || total, ',') into t from public.cotisation_totals() where month like '1999%';
    res := res || ' member_totals[' || t || ']';
    reset role;
  end loop;

  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
  set local role authenticated;
  begin insert into public.records (collection, id, data) values ('donations', 'zz', '{}'); res := res || ' member_insert=ALLOWED';
  exception when others then res := res || ' member_insert=blocked'; end;
  update public.records set data = data where collection in ('donations', 'plans', 'people'); get diagnostics n = row_count;
  res := res || ' member_update_rows=' || n;
  begin delete from public.records; res := res || ' member_delete=ALLOWED'; exception when others then res := res || ' member_delete=blocked'; end;
  begin perform public.save_records('[{"collection":"donations","id":"zz","data":{},"deleted":false}]'); res := res || ' member_save_records=ALLOWED';
  exception when others then res := res || ' member_save_records=blocked'; end;
  update public.members set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000a1'; get diagnostics n = row_count;
  res := res || ' member_self_promote_rows=' || n;
  -- availability: only on their own entry
  perform public.set_my_unavailable(array['2099-01-05', '2099-01-05', '2099-01-12']);
  reset role;
  select (data -> 'unavailable')::text into t from public.records where collection = 'people' and id = 'tp1';
  res := res || ' own_unavailable=' || t;
  select coalesce((data -> 'unavailable')::text, 'untouched') into t from public.records where collection = 'people' and id = 'tp2';
  res := res || ' other_person=' || t;

  -- ===== pending account and signed-out visitor =====
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated","aal":"aal1"}', true);
  set local role authenticated;
  select count(*) into n from public.records; res := res || ' pending_reads=' || n;
  begin perform * from public.cotisation_totals(); res := res || ' pending_totals=ALLOWED'; exception when others then res := res || ' pending_totals=blocked'; end;
  begin perform public.set_my_unavailable(array['2099-01-05']); res := res || ' pending_availability=ALLOWED'; exception when others then res := res || ' pending_availability=blocked'; end;
  reset role;
  set local role anon;
  begin perform 1 from public.records; res := res || ' anon_records=READABLE'; exception when others then res := res || ' anon_records=blocked'; end;
  begin perform * from public.cotisation_totals(); res := res || ' anon_totals=ALLOWED'; exception when others then res := res || ' anon_totals=blocked'; end;
  reset role;

  -- ===== administrator: can correct and remove; simultaneous edits never overwrite silently =====
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into n from public.records where collection = 'donations' and id in ('t1', 't2', 't3');
  res := res || ' admin_sees_entries=' || n;
  -- correct Sam to 18 (based on version 1) and remove Alex's January entry
  j := public.save_records('[{"collection":"donations","id":"t2","base":1,"deleted":false,"data":{"id":"t2","personId":"sam","amount":18,"date":"1999-01-12"}},
                             {"collection":"donations","id":"t1","base":1,"deleted":true,"data":{"id":"t1","personId":"alex","amount":20,"date":"1999-01-10"}}]');
  res := res || ' admin_edit=' || (j -> 0 ->> 'status') || '/v' || (j -> 0 ->> 'version') || ' admin_remove=' || (j -> 1 ->> 'status');
  select string_agg(month || '=' || total, ',') into t from public.cotisation_totals() where month like '1999%';
  res := res || ' totals_after[' || t || ']';
  -- a second admin still holding version 1 tries to set Sam to 99: refused, current record returned
  j := public.save_records('[{"collection":"donations","id":"t2","base":1,"deleted":false,"data":{"id":"t2","personId":"sam","amount":99,"date":"1999-01-12"}}]');
  res := res || ' stale_edit=' || (j -> 0 ->> 'status') || '/keeps=' || (j -> 0 -> 'data' ->> 'amount');
  -- retrying a save that already went through is harmless
  j := public.save_records('[{"collection":"donations","id":"t2","base":1,"deleted":false,"data":{"id":"t2","personId":"sam","amount":18,"date":"1999-01-12"}}]');
  res := res || ' retry_same=' || (j -> 0 ->> 'status');
  select string_agg(month || '=' || total, ',') into t from public.cotisation_totals() where month like '1999%';
  res := res || ' totals_final[' || t || ']';
  reset role;

  raise exception 'RESULT:%', res;
end $$;

-- Expected:
-- RESULT: member_sees_entries=0 member_totals[1999-01=35,1999-02=10] member_sees_entries=0 member_totals[1999-01=35,1999-02=10]
--  member_insert=blocked member_update_rows=0 member_delete=blocked member_save_records=blocked member_self_promote_rows=0
--  own_unavailable=["2099-01-05", "2099-01-12"] other_person=untouched
--  pending_reads=0 pending_totals=blocked pending_availability=blocked anon_records=blocked anon_totals=blocked
--  admin_sees_entries=3 admin_edit=ok/v2 admin_remove=ok totals_after[1999-01=18,1999-02=10]
--  stale_edit=conflict/keeps=18 retry_same=ok totals_final[1999-01=18,1999-02=10]
