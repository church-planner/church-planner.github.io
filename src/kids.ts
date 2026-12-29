import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './cloud'
import { defaultSettings, type Family, type KidsCheckIn, type KidsData, type KidsSettings, realCheckIns } from './logic/kids'

// Children's records are kept apart from the planner's shared data: they are read straight from
// the server by people with kids access, and never written to this device's storage.

export type KidsLevel = 'director' | 'volunteer' | 'none'
export interface KidsPerson { id: string; email: string; name: string | null; level: KidsLevel }
export interface KidsAccess { level: KidsLevel; manage: boolean; people: KidsPerson[] }

const LEVEL_KEY = 'cp-kids-access-v1'
const LOCK_KEY = 'cp-kids-locked-v1'
const PIN_KEY = 'cp-kids-pin-v1'
/** Check-ins older than this are fetched only when a report asks for that day. */
const WINDOW_DAYS = 45

/** True while this device is locked on the parents' check-in screen. */
export const kidsLocked = () => { try { return localStorage.getItem(LOCK_KEY) === '1' } catch { return false } }
export const kidsPin = () => { try { return localStorage.getItem(PIN_KEY) ?? '' } catch { return '' } }
export function setKidsPin(pin: string) { localStorage.setItem(PIN_KEY, pin) }
export function setKidsLocked(on: boolean) {
  if (on) localStorage.setItem(LOCK_KEY, '1')
  else localStorage.removeItem(LOCK_KEY)
  dispatchEvent(new Event('cp-kids-lock'))
}

/** The signed-in person's kids access, and (for the director and administrators) everyone's. */
export function useKidsAccess(userId: string) {
  const [access, setAccess] = useState<KidsAccess>(() => {
    // Offline or still loading: the level this device last saw for this person.
    try {
      const [who, level, manage] = (localStorage.getItem(LEVEL_KEY) ?? '').split(':')
      if (who === userId && userId) return { level: level as KidsLevel, manage: manage === '1', people: [] }
    } catch { /* storage unavailable */ }
    return { level: 'none', manage: false, people: [] }
  })
  const call = useCallback(async (target?: string, choice?: KidsLevel) => {
    if (!userId) return 'Denied'
    const { data, error } = await supabase.rpc('kids_access', target ? { target, choice } : {})
    if (error || !data) return error?.message ?? 'Failed'
    const next = data as KidsAccess
    setAccess(next)
    try { localStorage.setItem(LEVEL_KEY, `${userId}:${next.level}:${next.manage ? 1 : 0}`) } catch { /* fine */ }
    return ''
  }, [userId])
  useEffect(() => { void call() }, [call])
  return { ...access, assign: (target: string, choice: KidsLevel) => call(target, choice), refresh: () => call() }
}

type Collection = 'families' | 'checkins' | 'settings'
export interface KidsBackend {
  load(since: string): Promise<KidsData>
  day(date: string): Promise<KidsCheckIn[]>
  put(collection: Collection, items: { id: string }[]): Promise<void>
  removeFamily(id: string): Promise<void>
  /** Calls back whenever someone changes the kids data; returns how to stop. Optional: without it the page just polls. */
  watch?(changed: () => void): () => void
}

const daysAgo = (n: number) => {
  const d = new Date(Date.now() - n * 86400000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Reads every matching row, a thousand at a time (the server's page size). */
async function all<T>(collection: Collection, narrow?: (q: any) => any): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    let q = supabase.from('kids_records').select('data').eq('collection', collection).order('id').range(from, from + 999)
    if (narrow) q = narrow(q)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    out.push(...(data ?? []).map((r) => r.data as T))
    if (!data || data.length < 1000) return out
  }
}

export const cloudBackend: KidsBackend = {
  async load(since) {
    const [settings, families, checkins] = await Promise.all([
      all<KidsSettings & { id: string }>('settings'),
      all<Family>('families'),
      all<KidsCheckIn>('checkins', (q) => q.gte('data->>date', since)),
    ])
    return { settings: { ...defaultSettings(), ...settings[0] }, families, checkins: realCheckIns(checkins) }
  },
  day: async (date) => realCheckIns(await all<KidsCheckIn>('checkins', (q) => q.eq('data->>date', date))),
  async put(collection, items) {
    const { error } = await supabase.from('kids_records').upsert(items.map((data) => ({ collection, id: data.id, data })))
    if (error) throw new Error(error.message)
  },
  async removeFamily(id) {
    const gone = await supabase.from('kids_records').delete().eq('collection', 'checkins').eq('data->>familyId', id)
    if (gone.error) throw new Error(gone.error.message)
    const { error } = await supabase.from('kids_records').delete().eq('collection', 'families').eq('id', id)
    if (error) throw new Error(error.message)
  },
  watch(changed) {
    const channel = supabase.channel('kids-' + crypto.randomUUID())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kids_records' }, changed)
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  },
}

/** For looking at the screens during development: everything stays in memory. */
export function memoryBackend(seed: KidsData): KidsBackend {
  const data: KidsData = structuredClone(seed)
  const merge = <T extends { id: string }>(list: T[], items: T[]) => [...list.filter((x) => !items.some((i) => i.id === x.id)), ...items]
  return {
    load: async () => structuredClone({ ...data, checkins: realCheckIns(data.checkins) }),
    day: async (date) => realCheckIns(data.checkins).filter((c) => c.date === date),
    async put(collection, items) {
      if (collection === 'settings') data.settings = items[0] as unknown as KidsSettings
      else if (collection === 'families') data.families = merge(data.families, items as Family[])
      else data.checkins = merge(data.checkins, items as KidsCheckIn[])
    },
    async removeFamily(id) {
      data.families = data.families.filter((f) => f.id !== id)
      data.checkins = data.checkins.filter((c) => c.familyId !== id)
    },
  }
}

/**
 * The kids data, kept fresh while the page is open (other volunteers' check-ins appear within
 * a few seconds). Each change shows at once and is rolled back with a message if the server refuses it.
 */
export function useKids(backend: KidsBackend, onError: (message: string) => void) {
  const [data, setData] = useState<KidsData>()
  const [failed, setFailed] = useState(false)
  const writing = useRef(0)
  const reload = useCallback(async () => {
    if (writing.current) return
    try {
      const next = await backend.load(daysAgo(WINDOW_DAYS))
      if (!writing.current) { setData(next); setFailed(false) }
    } catch { setFailed(true) }
  }, [backend])

  useEffect(() => {
    void reload()
    const tick = () => { if (!document.hidden) void reload() }
    // Live changes arrive within a second; the timer is the fallback for a dropped connection.
    const timer = setInterval(tick, 20000)
    let soon = 0
    const stop = backend.watch?.(() => { clearTimeout(soon); soon = window.setTimeout(tick, 350) })
    addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); clearTimeout(soon); stop?.(); removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick) }
  }, [reload])

  async function change(apply: (d: KidsData) => KidsData, send: () => Promise<void>) {
    if (!data) return false
    writing.current++
    setData((d) => d && apply(d))
    try {
      await send()
      return true
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      // Read the server's copy again: it confirms the change, or takes a refused one back off the screen.
      writing.current--
      void reload()
    }
  }
  const merge = <T extends { id: string }>(list: T[], items: T[]) => [...list.filter((x) => !items.some((i) => i.id === x.id)), ...items]
  return {
    data, failed, reload,
    day: (date: string) => backend.day(date),
    saveFamilies: (list: Family[]) => change((d) => ({ ...d, families: merge(d.families, list) }), () => backend.put('families', list)),
    saveFamily: (f: Family) => change((d) => ({ ...d, families: merge(d.families, [f]) }), () => backend.put('families', [f])),
    removeFamily: (id: string) => change(
      (d) => ({ ...d, families: d.families.filter((f) => f.id !== id), checkins: d.checkins.filter((c) => c.familyId !== id) }),
      () => backend.removeFamily(id)),
    saveCheckIns: (rows: KidsCheckIn[]) => change((d) => ({ ...d, checkins: realCheckIns(merge(d.checkins, rows)) }), () => backend.put('checkins', rows)),
    saveSettings: (s: KidsSettings) => change((d) => ({ ...d, settings: s }), () => backend.put('settings', [{ ...s, id: 'main' }])),
  }
}
export type Kids = ReturnType<typeof useKids>
