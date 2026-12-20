import { useSyncExternalStore } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './cloud'
import type { DB } from './types'

// The browser keeps a full copy (so the app opens instantly and works offline);
// every change is also queued and pushed to the shared database.
const KEY = 'church-planner-db-v1'
const PENDING_KEY = 'church-planner-pending-v1'

const COLLS = ['people', 'songs', 'teams', 'plans', 'groups', 'events', 'checkins', 'funds', 'donations'] as const
type Coll = (typeof COLLS)[number]
type Item = { id: string }

/** One row of the shared `records` table. */
interface Row {
  collection: string
  id: string
  data: unknown
  deleted: boolean
}

export type SyncStatus = 'local' | 'loading' | 'saving' | 'saved' | 'offline'

export const emptyDB = (): DB => ({
  churchName: 'My Church',
  currency: 'USD',
  timezone: '',
  reminders: true,
  people: [],
  songs: [],
  teams: [],
  plans: [],
  groups: [],
  events: [],
  checkins: [],
  funds: [{ id: 'general', name: 'General Fund' }],
  donations: [],
})

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...emptyDB(), ...JSON.parse(raw) }
  } catch {
    // corrupted or unavailable storage: start empty
  }
  return emptyDB()
}

function loadPending(): [string, Row][] {
  try {
    const rows = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]') as Row[]
    return rows.map((r) => [`${r.collection}/${r.id}`, r])
  } catch {
    return []
  }
}

let db: DB = load()
/** Local changes not yet confirmed by the server, keyed by "collection/id". */
const pending = new Map<string, Row>(loadPending())
let status: SyncStatus = 'local'
let active = false
/** Standard (view-only) members never queue or upload changes. */
let canWrite = false
let flushing = false
let flushTimer: ReturnType<typeof setTimeout> | undefined
let channel: RealtimeChannel | null = null
let lastRefresh = 0

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function setStatus(s: SyncStatus) {
  if (status !== s) {
    status = s
    notify()
  }
}

/** Replaces local state without queueing anything for upload (used for incoming data). */
function setLocal(next: DB) {
  db = next
  localStorage.setItem(KEY, JSON.stringify(db))
  notify()
}

const savePending = () => localStorage.setItem(PENDING_KEY, JSON.stringify([...pending.values()]))

function queueDiff(prev: DB, next: DB) {
  for (const c of COLLS) {
    const before = new Map((prev[c] as Item[]).map((x) => [x.id, x]))
    for (const item of next[c] as Item[]) {
      const old = before.get(item.id)
      before.delete(item.id)
      if (!old || JSON.stringify(old) !== JSON.stringify(item))
        pending.set(`${c}/${item.id}`, { collection: c, id: item.id, data: item, deleted: false })
    }
    for (const old of before.values()) pending.set(`${c}/${old.id}`, { collection: c, id: old.id, data: old, deleted: true })
  }
  if (
    prev.churchName !== next.churchName ||
    prev.currency !== next.currency ||
    prev.timezone !== next.timezone ||
    prev.reminders !== next.reminders
  )
    pending.set('meta/settings', {
      collection: 'meta',
      id: 'settings',
      data: {
        churchName: next.churchName,
        currency: next.currency,
        timezone: next.timezone,
        reminders: next.reminders,
        // Lets reminder messages link back to the app (never a developer's localhost).
        ...(/^(localhost|127\.)/.test(location.hostname) ? {} : { appUrl: location.origin + location.pathname }),
      },
      deleted: false,
    })
  savePending()
}

function applyRow(d: DB, row: Row) {
  if (row.collection === 'meta') {
    if (row.id !== 'settings' || row.deleted) return
    const s = row.data as Partial<DB>
    if (typeof s.churchName === 'string') d.churchName = s.churchName
    if (typeof s.currency === 'string') d.currency = s.currency
    if (typeof s.timezone === 'string') d.timezone = s.timezone
    if (typeof s.reminders === 'boolean') d.reminders = s.reminders
    return
  }
  if (!(COLLS as readonly string[]).includes(row.collection)) return
  const arr = (d as unknown as Record<string, Item[]>)[row.collection]
  const i = arr.findIndex((x) => x.id === row.id)
  if (row.deleted) {
    if (i >= 0) arr.splice(i, 1)
  } else if (i >= 0) arr[i] = row.data as Item
  else arr.push(row.data as Item)
}

function scheduleFlush(ms: number) {
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => void flush(), ms)
}

async function flush() {
  if (!active || flushing || pending.size === 0) return
  flushing = true
  setStatus('saving')
  const batch = [...pending.entries()]
  const { error } = await supabase.from('records').upsert(batch.map(([, row]) => row))
  flushing = false
  if (!active) return
  if (error) {
    setStatus('offline')
    scheduleFlush(5000)
    return
  }
  // Only clear entries that were not edited again while the request was in flight.
  for (const [key, row] of batch) if (pending.get(key) === row) pending.delete(key)
  savePending()
  if (pending.size) scheduleFlush(0)
  else setStatus('saved')
}

async function fetchAll(): Promise<Row[]> {
  const rows: Row[] = []
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('records')
      .select('collection,id,data,deleted')
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data as Row[]))
    if (data.length < PAGE) return rows
  }
}

async function hydrate() {
  const rows = await fetchAll()
  if (!canWrite) {
    pending.clear()
    savePending()
    const view: DB = { ...emptyDB(), funds: [] }
    for (const row of rows) applyRow(view, row)
    setLocal(view)
    return
  }
  if (rows.length === 0) {
    // Brand-new shared database: whatever this device holds becomes the starting data.
    queueDiff({ ...emptyDB(), funds: [], churchName: '', currency: '' }, db)
    return
  }
  const next: DB = { ...emptyDB(), funds: [] }
  for (const row of rows) applyRow(next, row)
  if (next.funds.length === 0) {
    const fund = { id: 'general', name: 'General Fund' }
    next.funds.push(fund)
    pending.set('funds/general', { collection: 'funds', id: fund.id, data: fund, deleted: false })
  }
  // Unsaved local edits win over what the server had.
  for (const row of pending.values()) applyRow(next, row)
  setLocal(next)
}

async function refresh() {
  lastRefresh = Date.now()
  try {
    await hydrate()
    if (!active) return
    setStatus(pending.size ? 'saving' : 'saved')
    void flush()
  } catch {
    if (active) setStatus('offline')
  }
}

function onWake() {
  if (active && document.visibilityState === 'visible' && Date.now() - lastRefresh > 30_000) void refresh()
}

/** Call once a signed-in, approved member is known. Safe to call repeatedly. */
export async function startSync(write: boolean) {
  if (active) return
  active = true
  canWrite = write
  setStatus('loading')
  await refresh()
  if (!active) return
  channel = supabase
    .channel('records')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, (payload) => {
      const row = payload.new as Row
      if (!row?.id || pending.has(`${row.collection}/${row.id}`)) return
      const next = structuredClone(db)
      applyRow(next, row)
      setLocal(next)
    })
    .subscribe()
  addEventListener('online', onWake)
  document.addEventListener('visibilitychange', onWake)
}

/** Stops syncing. With `clear`, also wipes this device's copy (used on sign-out). */
export function stopSync(clear: boolean) {
  active = false
  canWrite = false
  clearTimeout(flushTimer)
  if (channel) void supabase.removeChannel(channel)
  channel = null
  removeEventListener('online', onWake)
  document.removeEventListener('visibilitychange', onWake)
  if (clear) {
    pending.clear()
    savePending()
    setLocal(emptyDB())
  }
  setStatus('local')
}

export const unsavedCount = () => pending.size

/** Pulls the latest data right now (used after server-side actions such as accepting a request). */
export const syncNow = () => refresh()

export function setDB(next: DB) {
  if (!canWrite) return // view-only: the database would reject it anyway
  const prev = db
  setLocal(next)
  queueDiff(prev, next)
  if (pending.size && active) {
    setStatus('saving')
    scheduleFlush(600)
  }
}

export function update(fn: (d: DB) => void) {
  const next = structuredClone(db)
  fn(next)
  setDB(next)
}

export function useDB(): DB {
  return useSyncExternalStore(subscribe, () => db)
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribe, () => status)
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)

export function save<K extends Coll>(key: K, item: DB[K][number]) {
  update((d) => {
    const arr = d[key] as Item[]
    const i = arr.findIndex((x) => x.id === item.id)
    if (i >= 0) arr[i] = item
    else arr.push(item)
  })
}

export function remove(key: Coll, id: string) {
  update((d) => {
    const rec = d as unknown as Record<string, Item[]>
    rec[key] = rec[key].filter((x) => x.id !== id)
  })
}
