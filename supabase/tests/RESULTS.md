# Live database checks

Both scripts in this folder were run against the live Supabase project on 2026-12-20.
Each one creates fictional data, ends by failing on purpose, and is rolled back, so nothing is left behind.
Run them again after any change to the database rules (Supabase dashboard, SQL editor).

## permissions.sql — passed

```
member_sees_entries=0 member_totals[1999-01=35,1999-02=10]
member_sees_entries=0 member_totals[1999-01=35,1999-02=10]
member_insert=blocked member_update_rows=0 member_delete=blocked member_save_records=blocked member_self_promote_rows=0
own_unavailable=["2099-01-05", "2099-01-12"] other_person=untouched
pending_reads=0 pending_totals=blocked pending_availability=blocked
anon_records=blocked anon_totals=blocked
admin_sees_entries=3 admin_edit=ok/v2 admin_remove=ok totals_after[1999-01=18,1999-02=10]
stale_edit=conflict/keeps=18 retry_same=ok totals_final[1999-01=18,1999-02=10]
```

Two approved members see only the collective totals and cannot create, change or delete anything.
A pending account and a signed-out visitor get nothing. An administrator can correct and remove an entry.
A second administrator working from an older copy is refused instead of overwriting.

## restore.sql — passed

```
before=50 totals_before[1999-01=35,1999-02=10] after_erase=0 erase_refused=0
after_restore=50 restore_refused=0 differing_records=0 totals_after[1999-01=35,1999-02=10]
```

Every record was backed up, erased and restored through the same save function the app uses.
All 50 came back identical and the monthly totals matched. Afterwards the database held no
test entries and no test accounts.

Not covered: restoring from the JSON file downloaded in Settings on a real device. Try it once with
"Download backup" then "Restore backup" before relying on it.
