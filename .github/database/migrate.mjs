// No npm dependencies. This job receives a database password only on main.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const baseline = JSON.parse(readFileSync(new URL('./manual-baseline.json', import.meta.url)))
const text = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')

export function plan(directory = 'supabase/migrations') {
  const seen = new Set()
  const pending = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const name = entry.name
    if (!entry.isFile() || !/^[0-9]+_[a-z0-9_]+\.sql$/.test(name)) throw Error('Unexpected entry in migrations directory')
    const sql = text(join(directory, name))
    const hash = createHash('sha256').update(sql).digest('hex')
    if (Object.hasOwn(baseline, name)) {
      if (baseline[name] !== hash) throw Error('Historical migration changed: ' + name)
      seen.add(name)
      continue
    }
    if (!/^\d{14}_/.test(name) || !sql.trim()) throw Error('Use YYYYMMDDHHMMSS_description.sql with nonempty SQL: ' + name)
    pending.push({ name, hash, sql })
  }
  for (const name of Object.keys(baseline)) if (!seen.has(name)) throw Error('Missing historical migration: ' + name)
  pending.sort((a,b) => a.name < b.name ? -1 : 1)
  for (let i = 1; i < pending.length; i++) {
    if (pending[i-1].name.slice(0,14) === pending[i].name.slice(0,14)) throw Error('Duplicate migration timestamp')
  }
  return pending
}

export function transaction(files) {
  // Encode SQL as data so psql cannot treat migration contents as client commands.
  const manifest = Buffer.from(JSON.stringify(files)).toString('base64')
  return `begin;
set local lock_timeout = '15s';
set local statement_timeout = '4min';
set local search_path = pg_catalog;
select pg_advisory_xact_lock(182576039, 1);
do $check$
begin
  if current_database() <> 'postgres' or to_regclass('public.records') is null
     or to_regclass('private.member_screenings') is null then
    raise exception 'Unexpected database or missing application schema';
  end if;
end $check$;
create table if not exists private.planner_migrations (
  name text primary key, checksum text not null, applied_at timestamptz not null default clock_timestamp()
);
revoke all on private.planner_migrations from public, anon, authenticated;
alter table private.planner_migrations enable row level security;
do $batch$
declare
  files jsonb := convert_from(decode('${manifest}', 'base64'), 'UTF8')::jsonb;
  f jsonb;
  history text[];
  n integer;
begin
  select array_agg(name || ':' || checksum order by name collate "C") into history from private.planner_migrations;
  n := coalesce(cardinality(history),0);
  if n > jsonb_array_length(files) then raise exception 'Missing previously applied migration'; end if;
  for i in 1..n loop
    f := files->(i-1);
    if history[i] is distinct from ((f->>'name') || ':' || (f->>'hash')) then
      raise exception 'Migration order or checksum differs at position %', i;
    end if;
  end loop;
  for i in n..(jsonb_array_length(files)-1) loop
    f := files->i;
    raise notice 'Applying %', f->>'name';
    perform set_config('search_path','public, extensions',true);
    execute f->>'sql';
    perform pg_catalog.set_config('search_path','pg_catalog',true);
    insert into private.planner_migrations(name,checksum) values(f->>'name',f->>'hash');
  end loop;
  raise notice 'Previously applied: %, newly applied: %', n, jsonb_array_length(files)-n;
end $batch$;
commit;
`
}

function main() {
  const files = plan()
  console.log('Verified %d manual baseline files. %d automated migrations in source.', Object.keys(baseline).length, files.length)
  if (process.argv[2] === '--check') return
  if (process.env.GITHUB_REF !== 'refs/heads/main' || process.env.GITHUB_REPOSITORY !== 'church-planner/church-planner.github.io')
    throw Error('Unexpected repository or branch')
  if (!process.env.PGPASSWORD) {
    if (files.length || process.env.GITHUB_EVENT_NAME === 'workflow_dispatch')
      throw Error('Set SUPABASE_DB_PASSWORD in the supabase-production environment before migrating')
    console.log('::warning::No automatic migrations yet. Database credentials have not been configured.')
    return
  }
  const result = spawnSync('psql', ['-X', '-q', '-w', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=terse'], {
    env: {
      PATH: process.env.PATH, PGDATABASE: 'postgres', PGPORT: '5432',
      PGHOST: 'aws-1-us-west-2.pooler.supabase.com', PGUSER: 'postgres.vjigzlatvnjfwkbxskni',
      PGPASSWORD: process.env.PGPASSWORD, PGCONNECT_TIMEOUT: '15', PGSSLMODE: 'verify-full',
      PGSSLROOTCERT: fileURLToPath(new URL('./supabase-ca.crt', import.meta.url)),
      PGAPPNAME: 'church-planner-github-actions',
    },
    input: transaction(files), stdio: ['pipe','inherit','inherit'],
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('Database migration failed. Pages deployment blocked.')
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
