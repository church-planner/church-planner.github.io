begin;

-- Only the RPCs below can modify screening state. Retire the old direct-write path.
lock table public.records, public.members in share row exclusive mode;
lock table public.member_screenings in access exclusive mode;
drop trigger screening_change on public.member_screenings;
drop function private.screening_change();
drop policy screening_admin on public.member_screenings;
revoke all on public.member_screenings from public, anon, authenticated;
revoke update(steps, revision, held) on public.member_screenings from authenticated;
alter table public.member_screenings set schema private;
alter table private.member_screenings
  add column case_id uuid not null unique default gen_random_uuid(),
  add column dual boolean not null default false,
  add column first_by uuid,
  add constraint screening_pending check (first_by is null or (dual and not held and steps=127));

create table private.screening_access (
  user_id uuid primary key,
  level text not null check (level in ('manager','reviewer','view','none'))
);
insert into private.screening_access
select user_id, case when row_number() over (order by created_at, user_id)=1
 then 'manager' else 'reviewer' end from public.members where role='admin';

-- No person identifiers in history. Removing a checklist severs the case mapping.
create table private.screening_audit (
  seq bigint generated always as identity primary key,
  case_id uuid,
  event jsonb not null
);
create index screening_audit_case on private.screening_audit(case_id,seq desc);
insert into private.screening_audit(case_id,event)
select s.case_id, a.item from private.member_screenings s
cross join lateral jsonb_array_elements(s.activity) with ordinality as a(item,ord)
order by s.case_id,a.ord desc;
alter table private.member_screenings drop column activity;
alter table private.screening_audit enable row level security;
alter table private.screening_access enable row level security;
revoke all on private.screening_audit, private.screening_access, private.member_screenings from public, anon, authenticated;

create function private.screening_level(who uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce((select a.level from private.screening_access a
    join public.members m using(user_id) where a.user_id=who and m.role='admin'),'none')
$$;
create function private.screening_log(k uuid, payload jsonb) returns void
language sql security definer set search_path='' as $$
  insert into private.screening_audit(case_id,event) values
    (k,payload || jsonb_build_object('actor',auth.uid(),'email',auth.jwt()->>'email','at',clock_timestamp()))
$$;

-- Send only an opaque change notification. Never broadcast names, audit data or IDs.
create table public.screening_signal (singleton boolean primary key check(singleton), token uuid not null);
insert into public.screening_signal values(true,gen_random_uuid());
alter table public.screening_signal enable row level security;
revoke all on public.screening_signal from public, anon, authenticated;
grant select on public.screening_signal to authenticated;
create policy screening_signal_read on public.screening_signal for select to authenticated
using ((select private.is_admin()));
alter publication supabase_realtime add table public.screening_signal;

create function private.screening_cleanup() returns trigger
language plpgsql security definer set search_path='' as $$
declare k uuid;
begin
  if old.collection='people' and (tg_op='DELETE' or new.deleted or new.collection<>'people' or new.id<>old.id) then
    delete from private.member_screenings where person_id=old.id returning case_id into k;
    if found then
      perform private.screening_log(k,'{"action":"removed"}');
      update public.screening_signal set token=gen_random_uuid();
    end if;
  end if;
  return null;
end $$;
create trigger screening_cleanup after delete or update of deleted,id,collection on public.records
for each row when (old.collection='people') execute function private.screening_cleanup();
delete from private.member_screenings s where not exists
  (select 1 from public.records r where r.collection='people' and r.id=s.person_id and not r.deleted);

create function private.screening_cancel_pending(who uuid) returns void
language plpgsql security definer set search_path='' as $$
declare k uuid;
begin
  for k in update private.member_screenings set first_by=null,revision=gen_random_uuid()
    where first_by=who returning case_id loop
    perform private.screening_log(k,'{"action":"cancel","before":127,"after":127,"review":null}');
  end loop;
end $$;

-- Revocation survives subsequent promotion. Never grant management by automatic succession.
create function private.screening_departure() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.role='admin' and (tg_op='DELETE' or new.role is distinct from old.role or new.user_id<>old.user_id) then
    delete from private.screening_access where user_id=old.user_id;
    perform private.screening_cancel_pending(old.user_id);
    perform private.screening_log(null,jsonb_build_object('target',old.user_id,'level','none'));
    update public.screening_signal set token=gen_random_uuid();
  end if;
  return null;
end $$;
create trigger screening_departure after delete or update of role,user_id on public.members
for each row execute function private.screening_departure();

create function public.screening_permissions(target uuid default null, choice text default null, expected text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lvl text; admins jsonb; changes jsonb;
begin
  if private.is_admin() is not true then raise exception 'Denied'; end if;
  if target is not null then
    perform pg_advisory_xact_lock(18489214);
    if private.screening_level(auth.uid())<>'manager' or target=auth.uid()
      or choice is null or choice not in ('none','view','reviewer','manager') then raise exception 'Denied'; end if;
    perform 1 from public.members where user_id=target and role='admin' for share;
    if not found or private.screening_level(target) is distinct from expected then raise exception 'Changed'; end if;
    insert into private.screening_access values(target,choice)
      on conflict(user_id) do update set level=excluded.level;
    if choice in ('view','none') then perform private.screening_cancel_pending(target); end if;
    perform private.screening_log(null,jsonb_build_object('target',target,'level',choice,'previous',expected));
    update public.screening_signal set token=gen_random_uuid();
  end if;
  lvl:=private.screening_level(auth.uid());
  if lvl='manager' then
    select jsonb_agg(jsonb_build_object('id',m.user_id,'email',m.email,'level',private.screening_level(m.user_id))
      order by m.created_at,m.user_id) into admins from public.members m where role='admin';
    select jsonb_agg(event order by seq desc) into changes from private.screening_audit where case_id is null;
  end if;
  return jsonb_build_object('level',lvl,'admins',coalesce(admins,'[]'),'changes',coalesce(changes,'[]'));
end $$;
create function public.screening_case(person text, command text default 'read', expected uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  s private.member_screenings%rowtype;
  lvl text;
  prior integer;
  bit_value integer;
  kind text := 'step';
  review boolean;
  history jsonb;
  pending uuid;
begin
  if private.is_admin() is not true or command is null then raise exception 'Denied'; end if;
  if command <> 'read' then
    perform 1 from private.screening_access where user_id=auth.uid() for share;
  end if;
  lvl := private.screening_level(auth.uid());
  if lvl='none' or (command<>'read' and lvl='view') then raise exception 'Denied'; end if;
  perform 1 from public.records where collection='people' and id=person and not deleted for share;
  if not found then raise exception 'Unavailable'; end if;
  select * into s from private.member_screenings where person_id=person for update;
  if not found then
    if command='read' then
      return '{"steps":0,"held":false,"dual":false,"first_by":null,"revision":null,"activity":[]}';
    end if;
    if expected is not null then raise exception 'Changed'; end if;
    insert into private.member_screenings(person_id,steps) values(person,0) returning * into s;
  elsif command<>'read' and expected is distinct from s.revision then raise exception 'Changed';
  end if;
  if command<>'read' then
    prior:=s.steps;
    pending:=s.first_by;
    if (prior & 1)=0 then s.steps:=0; end if;
    s.first_by:=null;
    if command='dual' then
      if lvl<>'manager' or prior=255 or pending is not null then raise exception 'Denied'; end if;
      s.dual:=not s.dual;
      kind:=case when s.dual then 'dual_on' else 'dual_off' end;
    elsif command='review' then
      if s.steps=0 then raise exception 'Consent first'; end if;
      s.held:=not s.held;
      review:=s.held;
      s.steps:=s.steps & 127;
    elsif command='cancel' then
      if pending is null or (pending<>auth.uid() and lvl<>'manager') then raise exception 'Denied'; end if;
      kind:='cancel';
    elsif command in ('1','2','4','8','16','32','64','128') then
      bit_value:=command::integer;
      if bit_value=1 then
        s.steps:=case when s.steps=0 then 1 else 0 end;
      elsif s.steps=0 then raise exception 'Consent first';
      elsif bit_value=128 then
        if s.held or s.steps not in (127,255) then raise exception 'Approval blocked'; end if;
        if s.steps=255 then s.steps:=127;
        elsif not s.dual then s.steps:=255;
        elsif pending is null then
          s.first_by:=auth.uid();
          kind:='first';
        elsif pending=auth.uid() or private.screening_level(pending) not in ('manager','reviewer') then
          raise exception 'Second reviewer required';
        else
          kind:='second';
          s.steps:=255;
        end if;
      else
        s.steps:=(s.steps # bit_value) & 127;
      end if;
    else raise exception 'Unknown action';
    end if;
    update private.member_screenings set steps=s.steps,held=s.held,dual=s.dual,first_by=s.first_by,
      revision=gen_random_uuid() where person_id=person returning * into s;
    perform private.screening_log(s.case_id,jsonb_build_object('action',kind,'before',prior,'after',s.steps,
      'review',review,'cancelled',pending is not null and kind='step'));
    update public.screening_signal set token=gen_random_uuid();
  end if;
  select jsonb_agg(event order by seq desc) into history from private.screening_audit where case_id=s.case_id;
  return jsonb_build_object('steps',s.steps,'revision',s.revision,'held',s.held,'dual',s.dual,
    'first_by',s.first_by,'activity',coalesce(history,'[]'));
end $$;

revoke all on function private.screening_log(uuid,jsonb),private.screening_level(uuid),
  private.screening_cancel_pending(uuid),private.screening_cleanup(),private.screening_departure(),
  public.screening_case(text,text,uuid),public.screening_permissions(uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.screening_case(text,text,uuid),public.screening_permissions(uuid,text,text) to authenticated;
commit;
