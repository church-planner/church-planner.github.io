-- Kids check-in updates on every signed-in device at once: a pickup at the desk shows in the
-- teacher's room list without waiting. Realtime sends a row only to people the read policy allows.
alter publication supabase_realtime add table public.kids_records;
