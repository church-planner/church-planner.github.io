import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, copyFileSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { plan, transaction } from './migrate.mjs'

test('manual SQL is immutable and excluded from execution', t => {
  const root = mkdtempSync(join(tmpdir(), 'planner-test-'))
  t.after(() => rmSync(root, {recursive:true, force:true}))
  const baseline = JSON.parse(readFileSync(new URL('./manual-baseline.json', import.meta.url)))
  for (const name in baseline) copyFileSync(join('supabase/migrations', name), join(root, name))
  assert.deepEqual(plan(root), [])
  const name = '20270102000000_example.sql'
  const file = join(root, name)
  const sql = 'select 1;\n'
  writeFileSync(file,sql)
  const [item] = plan(root)
  assert.equal(item.name,name)
  writeFileSync(file,sql.replace('\n','\r\n'))
  assert.equal(plan(root)[0].hash, item.hash)
  writeFileSync(join(root,'20270102000000_second.sql'),sql)
  assert.throws(() => plan(root), /Duplicate/)
  writeFileSync(join(root,Object.keys(baseline)[0]),sql)
  assert.throws(() => plan(root), /Historical/)
  assert.ok(!transaction([item]).includes(sql))
})
