import { beforeEach, describe, expect, it, vi } from 'vitest'
import { monthTotal } from '../src/logic/cotisations'
import type { Donation } from '../src/types'

/**
 * The sync code against a stand-in server that follows the same rule as the real one
 * (public.save_records): an edit is applied only if it was based on the current version.
 */
interface Rec { collection: string; id: string; data: unknown; deleted: boolean; version: number }
const server = { rows: new Map<string, Rec>(), offline: false }
const storage = new Map<string, string>()

vi.mock('../src/cloud', () => ({
  APP_URL: '',
  supabase: {
    from: () => {
      const q = {
        select: () => q,
        order: () => q,
        range: async () => (server.offline ? { data: null, error: new Error('offline') } : { data: [...server.rows.values()], error: null }),
      }
      return q
    },
    rpc: async (_name: string, args: { rows: (Rec & { base: number | null })[] }) => {
      if (server.offline) return { data: null, error: new Error('offline') }
      const out = args.rows.map((r) => {
        const key = `${r.collection}/${r.id}`
        const cur = server.rows.get(key)
        if (!cur) {
          server.rows.set(key, { collection: r.collection, id: r.id, data: r.data, deleted: r.deleted, version: 1 })
          return { collection: r.collection, id: r.id, status: 'ok', version: 1 }
        }
        const same = JSON.stringify(cur.data) === JSON.stringify(r.data) && cur.deleted === r.deleted
        if (r.base === cur.version || same) {
          Object.assign(cur, { data: r.data, deleted: r.deleted, version: cur.version + 1 })
          return { collection: r.collection, id: r.id, status: 'ok', version: cur.version }
        }
        return { ...cur, status: 'conflict' }
      })
      return { data: out, error: null }
    },
    channel: () => {
      const c = { on: () => c, subscribe: () => c }
      return c
    },
    removeChannel: async () => {},
  },
}))

vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' })
const events: string[][] = []
vi.stubGlobal('addEventListener', () => {})
vi.stubGlobal('removeEventListener', () => {})
vi.stubGlobal('dispatchEvent', (e: CustomEvent<string[]>) => events.push(e.detail))

const store = await import('../src/store')
const gift = (id: string, personId: string, amount: number, date: string): Donation => ({ id, personId, fundId: '', amount, date, method: '', note: '' })
const onServer = (id: string) => server.rows.get(`donations/${id}`)
const db = () => JSON.parse(JSON.stringify(storeDB())) as { donations: Donation[]; people: { id: string }[] }
let storeDB: () => unknown

beforeEach(async () => {
  store.stopSync(true)
  server.rows.clear()
  server.offline = false
  storage.clear()
  events.length = 0
  // read the live database through a change-free update
  storeDB = () => {
    let snapshot: unknown
    store.update((d) => void (snapshot = structuredClone(d)))
    return snapshot
  }
  await store.startSync(true, 'admin-1:admin')
})

describe('saving', () => {
  it('reports saved only after the server has the change', async () => {
    store.save('donations', gift('g1', 'alex', 20, '2026-01-01'))
    expect(store.unsavedCount()).toBeGreaterThan(0)
    expect(await store.flushNow()).toBe('saved')
    expect(onServer('g1')?.data).toMatchObject({ amount: 20 })
    expect(store.unsavedCount()).toBe(0)
  })

  it('reports unsent while offline, keeps the change, and sends it when the connection returns', async () => {
    server.offline = true
    store.save('donations', gift('g1', 'alex', 20, '2026-01-01'))
    expect(await store.flushNow()).toBe('unsent')
    expect(onServer('g1')).toBeUndefined()
    expect(store.unsavedCount()).toBeGreaterThan(0)
    server.offline = false
    expect(await store.flushNow()).toBe('saved')
    expect(onServer('g1')?.data).toMatchObject({ amount: 20 })
  })

  it('sending the same change twice does not duplicate or conflict', async () => {
    store.save('donations', gift('g1', 'alex', 20, '2026-01-01'))
    await store.flushNow()
    store.save('donations', gift('g1', 'alex', 25, '2026-01-01'))
    expect(await store.flushNow()).toBe('saved')
    expect(onServer('g1')).toMatchObject({ version: 2, data: { amount: 25 } })
    expect([...server.rows.keys()].filter((k) => k.startsWith('donations/'))).toHaveLength(1)
  })
})

describe('two administrators editing the same record', () => {
  it('never overwrites the other edit, never reports it as saved, and shows their version', async () => {
    store.save('donations', gift('g1', 'sam', 15, '2026-01-01'))
    await store.flushNow()
    // another administrator changes it to 18 on their own device
    Object.assign(onServer('g1')!, { data: gift('g1', 'sam', 18, '2026-01-01'), version: 2 })
    // this device, still on version 1, changes it to 99
    store.save('donations', gift('g1', 'sam', 99, '2026-01-01'))
    expect(await store.flushNow()).toBe('conflict')
    expect(onServer('g1')).toMatchObject({ version: 2, data: { amount: 18 } })
    expect(db().donations.find((d) => d.id === 'g1')?.amount).toBe(18)
    expect(events).toHaveLength(1)
    expect(store.unsavedCount()).toBe(0)
  })

  it('accepts the next edit once it is based on the current version', async () => {
    store.save('donations', gift('g1', 'sam', 15, '2026-01-01'))
    await store.flushNow()
    Object.assign(onServer('g1')!, { data: gift('g1', 'sam', 18, '2026-01-01'), version: 2 })
    store.save('donations', gift('g1', 'sam', 99, '2026-01-01'))
    await store.flushNow()
    store.save('donations', gift('g1', 'sam', 21, '2026-01-01'))
    expect(await store.flushNow()).toBe('saved')
    expect(onServer('g1')).toMatchObject({ version: 3, data: { amount: 21 } })
  })
})

describe('what stays on the device', () => {
  it('never writes individual cotisations to browser storage, saved or waiting', async () => {
    server.offline = true
    store.save('donations', gift('g1', 'alex', 20, '2026-01-01'))
    store.save('people', { id: 'p1', firstName: 'Alex', lastName: 'T', email: '', phone: '', birthdate: '', status: 'member', household: '', notes: '' })
    await store.flushNow()
    const written = [...storage.values()].join('\n')
    expect(written).toContain('"p1"')
    expect(written).not.toContain('"g1"')
    expect(written).not.toContain('donations/g1')
  })

  it('starts from nothing when a different account uses the same device', async () => {
    store.save('people', { id: 'p1', firstName: 'Alex', lastName: 'T', email: '', phone: '', birthdate: '', status: 'member', household: '', notes: '' })
    store.save('donations', gift('g1', 'alex', 20, '2026-01-01'))
    await store.flushNow()
    store.stopSync(false) // session ended without signing out
    server.offline = true // the next person opens the app with no connection
    await store.startSync(false, 'member-2:staff')
    expect(db().donations).toEqual([])
    expect(db().people).toEqual([])
    expect([...storage.values()].join('\n')).not.toContain('"p1"')
  })
})

describe('backup and restore', () => {
  it('restoring a backup after erasing brings back the same monthly totals on the server', async () => {
    store.update((d) => {
      d.donations.push(gift('a', 'alex', 20, '2026-01-01'), gift('b', 'sam', 15, '2026-01-01'), gift('c', 'alex', 10, '2026-02-01'))
    })
    await store.flushNow()
    const backup = JSON.stringify(storeDB())

    store.setDB(store.emptyDB())
    expect(await store.flushNow()).toBe('saved')
    const live = () => [...server.rows.values()].filter((r) => r.collection === 'donations' && !r.deleted).map((r) => r.data as Donation)
    expect(live()).toEqual([])

    store.setDB({ ...store.emptyDB(), ...JSON.parse(backup) })
    expect(await store.flushNow()).toBe('saved')
    expect(monthTotal(live(), '2026-01')).toBe(35)
    expect(monthTotal(live(), '2026-02')).toBe(10)
    expect(live()).toHaveLength(3)
  })
})

describe('private cotisation drafts', () => {
  const draft = { period: '2027-01', fields: { alex: { text: '44,50', before: 80 } } }

  it('protects edits from reload without saving or persisting them', async () => {
    store.setSheetDraft(draft)
    expect(store.unsavedCount()).toBe(1)
    await store.flushNow()
    expect(store.getSheetDraft()).toEqual(draft)
    expect([...storage.values()].join('')).not.toContain('44,50')
    expect(db().donations).toEqual([])
    store.setSheetDraft(null)
    expect(store.unsavedCount()).toBe(0)
  })

  it('drops drafts on session end and ignores writes in member mode', async () => {
    store.setSheetDraft(draft)
    store.stopSync(false)
    expect(store.getSheetDraft()).toBeNull()
    await store.startSync(false, 'staff-1:staff')
    store.setSheetDraft(draft)
    expect(store.getSheetDraft()).toBeNull()
  })
})

describe('shared playlists', () => {
  it('syncs admin changes, prevents member updates and removes only the app record', async () => {
    const playlist = { id: 'choir', title: 'Sunday', spotifyId: '37i9dQZF1DXcBWIGoYBM5M' }
    store.save('playlists', playlist)
    expect(await store.flushNow()).toBe('saved')
    expect(server.rows.get('playlists/choir')?.data).toEqual(playlist)
    store.stopSync(true)
    await store.startSync(false, 'member:staff')
    store.remove('playlists', playlist.id)
    expect(store.unsavedCount()).toBe(0)
    store.stopSync(true)
    await store.startSync(true, 'admin-1:admin')
    store.remove('playlists', playlist.id)
    expect(await store.flushNow()).toBe('saved')
    expect(server.rows.get('playlists/choir')?.deleted).toBe(true)
  })
})
