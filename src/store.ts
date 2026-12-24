import { SOCIALS, type Social } from './logic/socials'
import { useSyncExternalStore } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { APP_URL, supabase } from './cloud'
import type { DB } from './types'

// The browser keeps a full copy (so the app opens instantly and works offline);
// every change is also queued and pushed to the shared database.
const KEY = 'church-planner-db-v1'
const PENDING_KEY = 'church-planner-pending-v1'

const OWNER_KEY = 'church-planner-owner-v1'

const COLLS = ['people', 'songs', 'playlists', 'teams', 'plans', 'groups', 'events', 'checkins', 'funds', 'donations', 'announcements', 'messages'] as const
/** Individual cotisations are never written to this device's storage: they live in memory only. */
const PRIVATE = 'donations'
type Coll = (typeof COLLS)[number]
type Item = { id: string }

/** One row of the shared `records` table. */
interface Row {
  collection: string
  id: string
  data: unknown
  deleted: boolean
  /** Version the server holds (incoming rows) . */
  version?: number
  /** Version this edit was based on (queued rows). The server refuses the edit if it has moved on. */
  base?: number
}

export type SyncStatus = 'local' | 'loading' | 'saving' | 'saved' | 'offline'

export const emptyDB = (): DB => ({
  churchName: 'My Church',
  socials: {},
  currency: 'USD',
  timezone: '',
  reminders: true,
  people: [],
  songs: [],
  playlists: [],
  teams: [],
  plans: [],
  groups: [],
  events: [],
  checkins: [],
  announcements: [],
  messages: [],
  funds: [{ id: 'general', name: 'General Fund' }],
  donations: [],
})

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY)
    // Copies written by older versions may still hold individual cotisations: never load them.
    if (raw) return { ...emptyDB(), ...JSON.parse(raw), [PRIVATE]: [], messages: [] }
  } catch {
    // corrupted or unavailable storage: start empty
  }
  return emptyDB()
}

function loadPending(): [string, Row][] {
  try {
    const rows = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]') as Row[]
    return rows.filter((r) => r.collection !== PRIVATE).map((r) => [`${r.collection}/${r.id}`, r])
  } catch {
    return []
  }
}

let db: DB = load()
/** Local changes not yet confirmed by the server, keyed by "collection/id". */
const pending = new Map<string, Row>(loadPending())
/** Latest server version seen for each record, keyed like `pending`. */
const versions = new Map<string, number>()
let status: SyncStatus = 'local'
let active = false
/** Standard (view-only) members never queue or upload changes. */
let canWrite = false
let flushing = false
/** Counts edits the server refused because someone else changed the record first. */
let conflicts = 0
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
  localStorage.setItem(KEY, JSON.stringify({ ...db, [PRIVATE]: [], messages: [] }))
  notify()
}

const savePending = () => localStorage.setItem(PENDING_KEY, JSON.stringify([...pending.values()].filter((r) => r.collection !== PRIVATE)))

/** Queues one change, remembering which server version it was made against. */
function queue(row: Row) {
  const key = `${row.collection}/${row.id}`
  pending.set(key, { ...row, base: pending.get(key)?.base ?? versions.get(key) })
}

function queueDiff(prev: DB, next: DB) {
  for (const c of COLLS) {
    const before = new Map((prev[c] as Item[]).map((x) => [x.id, x]))
    for (const item of next[c] as Item[]) {
      const old = before.get(item.id)
      before.delete(item.id)
      if (!old || JSON.stringify(old) !== JSON.stringify(item))
        queue({ collection: c, id: item.id, data: item, deleted: false })
    }
    for (const old of before.values()) queue({ collection: c, id: old.id, data: old, deleted: true })
  }
  if (
    prev.churchName !== next.churchName ||
    prev.currency !== next.currency ||
    JSON.stringify(prev.socials ?? {}) !== JSON.stringify(next.socials ?? {}) ||
    prev.timezone !== next.timezone ||
    prev.reminders !== next.reminders ||
    prev.practiceReminders !== next.practiceReminders
  )
    queue({
      collection: 'meta',
      id: 'settings',
      data: {
        churchName: next.churchName,
        currency: next.currency,
        socials: next.socials ?? {},
        timezone: next.timezone,
        reminders: next.reminders,
        practiceReminders: next.practiceReminders !== false,
        // Lets serving emails link back to the published app.
        appUrl: APP_URL,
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
    if (s.socials && typeof s.socials === 'object') {
      d.socials = {}
      for (const kind of Object.keys(SOCIALS) as Social[]) {
        const link = (s.socials as Record<string, unknown>)[kind]
        if (typeof link === 'string' && link.length <= 300) d.socials[kind] = link
      }
    }
    if (typeof s.timezone === 'string') d.timezone = s.timezone
    if (typeof s.reminders === 'boolean') d.reminders = s.reminders
    if (typeof s.practiceReminders === 'boolean') d.practiceReminders = s.practiceReminders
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
  const { data, error } = await supabase.rpc('save_records', {
    rows: batch.map(([, r]) => ({ collection: r.collection, id: r.id, data: r.data, deleted: r.deleted, base: r.base ?? null })),
  })
  flushing = false
  if (!active) return
  if (error) {
    setStatus('offline')
    scheduleFlush(5000)
    return
  }
  const results = new Map((data as (Row & { status: string })[]).map((r) => [`${r.collection}/${r.id}`, r]))
  const lost: Row[] = []
  for (const [key, row] of batch) {
    const res = results.get(key)
    if (!res) continue
    versions.set(key, res.version!)
    const current = pending.get(key)
    if (res.status === 'conflict') {
      // Someone else changed this record first. Their version stays; ours is dropped, never merged blindly.
      pending.delete(key)
      lost.push(res)
    } else if (current === row) pending.delete(key)
    // Edited again while the request was in flight: the newer edit now builds on what was just saved.
    else if (current) current.base = res.version
  }
  if (lost.length) {
    conflicts += lost.length
    const next = structuredClone(db)
    for (const row of lost) applyRow(next, row)
    setLocal(next)
    dispatchEvent(new CustomEvent('cp-conflict', { detail: lost.map((r) => describe(r)) }))
  }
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
      .select('collection,id,data,deleted,version')
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data as Row[]))
    if (data.length < PAGE) {
      for (const r of rows) versions.set(`${r.collection}/${r.id}`, r.version ?? 1)
      return rows
    }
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
    queue({ collection: 'funds', id: fund.id, data: fund, deleted: false })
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

/** A short human name for a record, for messages. */
function describe(row: Row) {
  const d = (row.data ?? {}) as Record<string, unknown>
  const name = d.title ?? d.name ?? ([d.firstName, d.lastName].filter(Boolean).join(' ') || undefined)
  return typeof name === 'string' && name ? name : row.collection === 'donations' ? 'a contribution entry' : `a record in ${row.collection}`
}

/** Call once a signed-in, approved member is known. Safe to call repeatedly. */
export async function startSync(write: boolean, owner = '') {
  if (active) return
  // A different person (or the same person with a different role) on this device: start from nothing.
  if (localStorage.getItem(OWNER_KEY) !== owner) {
    pending.clear()
    savePending()
    setLocal(emptyDB())
    localStorage.setItem(OWNER_KEY, owner)
  }
  versions.clear()
  active = true
  canWrite = write
  setStatus('loading')
  await refresh()
  if (!active) return
  channel = supabase
    .channel('records')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, (payload) => {
      const row = payload.new as Row
      if (!row?.id) return
      if (row.version) versions.set(`${row.collection}/${row.id}`, row.version)
      // An unsaved local edit stays on screen; saving it will report the clash instead of overwriting.
      if (pending.has(`${row.collection}/${row.id}`)) return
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
  setSheetDraft(null)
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
    localStorage.removeItem(OWNER_KEY)
  } else if (db[PRIVATE].length || db.messages?.length) {
    // Session ended without a sign-out: private entries leave memory at once.
    setLocal({ ...db, [PRIVATE]: [], messages: [] })
  }
  setStatus('local')
}

// Unsubmitted fields survive route changes only within this admin session.
type SheetDraft = { period: string; fields: Record<string, { text: string; before: number | null }> }
let sheetDraft: SheetDraft | null = null
export const getSheetDraft = () => sheetDraft
export function setSheetDraft(next: SheetDraft | null) {
  if (next && !canWrite) return
  sheetDraft = next
  notify()
}
export function useSheetDraft() {
  return useSyncExternalStore(subscribe, getSheetDraft)
}
export const unsavedCount = () => pending.size + (sheetDraft ? Object.keys(sheetDraft.fields).length : 0)
/** Unsent cotisation entries. These exist only in this open page, never in the device's storage. */
export const unsavedPrivateCount = () => [...pending.values()].filter((r) => r.collection === PRIVATE).length

/**
 * Sends queued changes now and reports whether the server confirmed all of them.
 * Screens use this to say "Saved" only once it is true.
 */
export async function flushNow(): Promise<'saved' | 'conflict' | 'unsent'> {
  const before = conflicts
  clearTimeout(flushTimer)
  for (let i = 0; flushing && i < 100; i++) await new Promise((r) => setTimeout(r, 100))
  await flush()
  // A refused edit leaves the queue too, so an empty queue alone does not mean it was saved.
  if (conflicts !== before) return 'conflict'
  return pending.size === 0 && status !== 'offline' ? 'saved' : 'unsent'
}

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
