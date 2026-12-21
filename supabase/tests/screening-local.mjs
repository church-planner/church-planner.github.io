import {PGlite} from '@electric-sql/pglite'
import fs from 'node:fs'
const db=new PGlite()
try{
await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
create publication supabase_realtime;
create table public.members(user_id uuid primary key, email text, role text,created_at timestamptz);
create table public.records(collection text,id text,deleted boolean default false,primary key(collection,id));
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('demo.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('email','demo@example.invalid')$$;
create function private.is_admin() returns boolean language sql stable security definer as $$select exists(select 1 from public.members where user_id=auth.uid() and role='admin')$$;
grant usage on schema auth,private to authenticated;
insert into public.members select ('00000000-0000-0000-0000-00000000000'||i)::uuid,'demo'||i,case when i=4 then 'staff' else 'admin' end, now()+i*interval '1 hour' from generate_series(1,4)i;
insert into public.records(collection,id) values('people','p'),('people','q');
`)
for (let file of ['20261223_member_screenings','20261224_screening_activity','20261225_screening_controls']) {
 if(file.startsWith('20261225'))await db.exec(`alter table member_screenings disable trigger screening_change;
insert into member_screenings(person_id,steps,activity) values('q',1,'[{"before":0,"after":1,"review":null}]'),('orphan',1,'[]');
alter table member_screenings enable trigger screening_change;`)
 await db.exec(fs.readFileSync('supabase/migrations/'+file+'.sql','utf8'))
 console.log(file,'applied')
}
await db.exec(fs.readFileSync('supabase/tests/screening_controls.sql','utf8'))
console.log('PASS: local screening database checks')
}catch(e){console.error(e.message,e.where,e.hint,e.position);process.exitCode=1}finally{await db.close()}
