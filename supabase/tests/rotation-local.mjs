import {PGlite} from '@electric-sql/pglite'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
const q=async sql=>(await db.query(sql)).rows
const scalar=async sql=>Object.values((await q(sql))[0])[0]
try{
await db.exec(`create schema private; create schema auth; create role anon; create role authenticated;create role service_role;
 create function private.is_admin() returns boolean language sql as 'select true';
 create function private.is_member() returns boolean language sql as 'select true';
 create function auth.uid() returns uuid language sql as 'select ''10000000-0000-0000-0000-000000000001''::uuid';`)
await db.exec(`create table public.members(user_id uuid,email text);insert into members values(auth.uid(),'test@invalid.local');
 create table public.records(collection text,id text,data jsonb,deleted boolean default false,version integer default 1,primary key(collection,id));
 create table public.reminders_sent(assignment_id text,plan_start text);
 insert into records values('people','a','{"email":"test@invalid.local","unavailable":[],"status":"member"}');`)
await db.exec(readFileSync('supabase/manual/20261222_mail_schedule.sql','utf8'))
for(const name of readdirSync('supabase/migrations').filter(s=>s.startsWith('202612220')))await db.exec(readFileSync('supabase/migrations/'+name,'utf8'))
assert.equal(await scalar("select my_month('2027-01')"),false)
assert.equal(await scalar("select my_month('2027-01',true,'{}')"),true)
assert.equal(await scalar("select my_month('2027-02')"),false)
assert.equal(await scalar("select count(*)::int from current_month_replies"),1)
await assert.rejects(q("select my_month('2027-01',true,array['2027-01-03'])"))
assert.deepEqual(await q("select period,blockout as a,nudge as b,release_at as c from private.rotation_dates('2027-01-01')"),[{period:'2027-02',a:new Date('2027-01-16T16:00Z'),b:new Date('2027-01-18T01:00Z'),c:new Date('2027-01-18T18:00Z')}])
console.log(await q("select name, to_char(due at time zone 'America/Phoenix','YYYY-MM-DD HH24:MI') as phoenix from mail_jobs"))
await q(`select save_rotation('[{"data":{"id":"s","date":"2027-01-03"}}]','{"a":1}','2027-01')`)
await assert.rejects(q(`select save_rotation('[{"data":{"id":"s","date":"2027-01-03"},"base":7}]','{"a":1}','2027-01')`))
await db.exec(`insert into records values('donations','d','{"amount":0,"personId":"a","date":"2027-01-01"}');
update records set data=jsonb_set(data,'{amount}','10') where id='d';update records set deleted=true where id='d';`)
assert.equal(await scalar("select count(*)::int from cotisation_history('2027-01')"),3)
await db.exec("insert into mail_jobs(name,due) values('trial',now()-interval '1 minute')")
const enqueue=`select queue_mail('trial',due,'[{"address":"a","batch":"one"},{"address":"b","batch":"one"},{"address":"c","batch":"one"}]') from mail_jobs where name='trial'`
assert.equal(await scalar(enqueue),true)
assert.equal(await scalar(enqueue),false)
const take=x=>scalar("select reserve_mail('trial','one','"+x+"')")
assert.ok(await take('a'));assert.equal(await take('a'),null)
await db.exec("update mail_attempts set state='accepted' where recipient='a'")
assert.ok(await take('b'));await db.exec("update mail_attempts set started=now()-interval '16 minutes' where recipient='b'")
await q(`select reconcile_mail('trial','[{"address":"c","batch":"one"}]',now())`)
assert.deepEqual((await q("select state from mail_attempts order by recipient")).map(x=>x.state),['accepted','unknown','queued'])
assert.equal(await take('b'),null)
await db.exec("update mail_jobs set paused=true where name='trial'")
assert.equal(await take('c'),null)
await db.exec("update mail_jobs set paused=false where name='trial'")
assert.ok(await take('c'))
assert.equal(await scalar("select has_function_privilege('authenticated','public.reserve_mail(text,text,text)','execute')"),false)
// Test the production date calculation and tick against mocked cron and HTTP.
await db.exec(`create schema cron; create table cron.job(jobname text,active boolean);
insert into cron.job values('mail-requests',true);
create schema net;create table net.called(t timestamptz);
create table public.app_secrets(name text,value text);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns void
language sql as 'insert into net.called values(now())';
create table private.clock(t timestamptz); insert into private.clock values('2027-01-16 16:00Z');`)
const sql=readFileSync('supabase/migrations/20261222071100_monthly_rotation.sql','utf8')
const tick=sql.slice(sql.indexOf('create function private.rotation_tick'),sql.indexOf('revoke all')).replaceAll('now()','(select t from private.clock)').replace('create function','create or replace function')
await db.exec(tick)
for(const [date,count] of [['2026-12-26 18:00Z',0],['2027-01-16 15:59Z',0],['2027-01-16 16:00Z',1],['2027-01-18 01:00Z',2],['2027-01-18 17:59Z',2],['2027-01-18 18:00Z',3]]){
  await db.exec("update private.clock set t='"+date+"';select private.rotation_tick()")
  assert.equal(await scalar("select count(*)::int from net.called"),count)
}
assert.equal(await scalar("select params->>'month' from mail_jobs where name='requests'"),'2027-02')
await db.exec("update mail_jobs set due=now()-interval '1 hour', done=null where name='requests'")
for(const [ids,expected] of [[['x'],true],[['x','y'],false],[['y'],true]]){
 const batch=JSON.stringify(ids)
 await q(`select queue_mail('requests',due,'${JSON.stringify([{batch,address:'local'}])}') from mail_jobs where name='requests'`)
 assert.equal(!!(await scalar(`select reserve_mail('requests','${batch}','local')`)),expected)
}
console.log('Simulated cron cycle and overlapping request reservations passed')
console.log('Isolated SQL verification passed')
} catch(e){ console.error(e.message,e.where,e.position);process.exitCode=1 } finally{await db.close()}
