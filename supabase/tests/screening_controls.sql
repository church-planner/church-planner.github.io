-- Local fixture only. Run with screening-local.mjs on an empty in-memory database.
begin;
do $$begin
  assert not exists(select from private.member_screenings where person_id='orphan');
  assert (select count(*) from private.screening_audit)=1;
  assert not has_table_privilege('authenticated','private.screening_audit','SELECT');
  assert not has_table_privilege('authenticated','private.screening_audit','UPDATE');
  assert not has_table_privilege('authenticated','private.screening_audit','DELETE');
  assert not has_table_privilege('authenticated','private.screening_audit','INSERT');
  assert not has_any_column_privilege('authenticated','private.member_screenings','UPDATE');
  assert not has_function_privilege('anon','public.screening_case(text,text,uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','private.screening_log(uuid,jsonb)','EXECUTE');
end$$;

set local role authenticated;
do $$
declare
  a text:='00000000-0000-0000-0000-000000000001';
  b text:='00000000-0000-0000-0000-000000000002';
  c text:='00000000-0000-0000-0000-000000000003';
  r jsonb; stale uuid; i integer;
begin
  perform set_config('demo.uid','00000000-0000-0000-0000-000000000004',true);
  begin perform public.screening_case('q'); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  begin perform public.screening_permissions(); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  assert (select count(*) from public.screening_signal)=0;
  perform set_config('demo.uid',a,true);
  assert public.screening_permissions()->>'level'='manager';
  assert jsonb_array_length(public.screening_case('q')->'activity')=1;
  assert public.screening_case('p')->>'dual'='false';
  begin perform public.screening_permissions(a::uuid,'none','manager'); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  perform public.screening_permissions(c::uuid,'view','reviewer');
  perform set_config('demo.uid',c,true);
  assert public.screening_case('q')->>'steps'='1';
  begin perform public.screening_case('p','1'); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  perform set_config('demo.uid',a,true);
  perform public.screening_permissions(c::uuid,'none','view');
  perform set_config('demo.uid',c,true);
  begin perform public.screening_case('q'); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  perform set_config('demo.uid',b,true);
  begin perform public.screening_permissions(b::uuid,'manager','reviewer'); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  begin perform public.screening_case('p','dual'); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  begin perform public.screening_case('p','128'); assert false; exception when raise_exception then assert sqlerrm='Consent first'; end;
  perform set_config('demo.uid',a,true);
  perform public.screening_permissions(c::uuid,'manager','none');
  r:=public.screening_case('p','dual');
  stale:=(r->>'revision')::uuid;
  for i in 0..6 loop r:=public.screening_case('p',(1<<i)::text,(r->>'revision')::uuid); end loop;
  begin perform public.screening_case('p','128',stale); assert false; exception when raise_exception then assert sqlerrm='Changed'; end;
  r:=public.screening_case('p','128',(r->>'revision')::uuid);
  assert r->>'first_by'=a and r->>'steps'='127';
  begin perform public.screening_case('p','128',(r->>'revision')::uuid); assert false; exception when raise_exception then assert sqlerrm='Second reviewer required'; end;
  begin perform public.screening_case('p','dual',(r->>'revision')::uuid); assert false; exception when raise_exception then assert sqlerrm='Denied'; end;
  perform set_config('demo.uid',b,true);
  r:=public.screening_case('p','128',(r->>'revision')::uuid);
  assert r->>'steps'='255' and r#>>'{activity,0,actor}'=b and r#>>'{activity,1,actor}'=a;
  r:=public.screening_case('p','review',(r->>'revision')::uuid);
  begin perform public.screening_case('p','128',(r->>'revision')::uuid); assert false; exception when raise_exception then assert sqlerrm='Approval blocked'; end;
  r:=public.screening_case('p','review',(r->>'revision')::uuid);
  r:=public.screening_case('p','128',(r->>'revision')::uuid);
  perform set_config('demo.uid',a,true);
  perform public.screening_permissions(b::uuid,'view','reviewer');
  r:=public.screening_case('p');
  assert r->>'first_by' is null and r->>'steps'='127';
  r:=public.screening_case('p','dual',(r->>'revision')::uuid);
  r:=public.screening_case('p','128',(r->>'revision')::uuid);
  assert r->>'steps'='255';
  r:=public.screening_case('p','1',(r->>'revision')::uuid);
  assert r->>'steps'='0';
end $$;
reset role;
update public.records set deleted=true where id='p';
delete from public.records where id='q';
do $$begin
  assert not exists(select from private.member_screenings);
  assert (select count(*) from private.screening_audit where event->>'action'='removed')=2;
end $$;
update public.members set role='staff' where email='demo3';
update public.members set role='admin' where email='demo3';
do $$begin
  assert private.screening_level('00000000-0000-0000-0000-000000000003')='none';
  assert not has_table_privilege('authenticated','public.screening_signal','UPDATE');
  assert not has_table_privilege('anon','public.screening_signal','SELECT');
  assert not has_table_privilege('authenticated','private.screening_access','UPDATE');
end $$;
rollback;
