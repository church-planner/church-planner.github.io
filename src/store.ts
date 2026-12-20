import { useSyncExternalStore } from 'react'
import type { DB } from './types'

// All data lives in the browser (localStorage), so the app needs no server.
const KEY = 'church-planner-db-v1'

export const emptyDB = (): DB => ({
  churchName: 'My Church',
  currency: 'USD',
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

let db: DB = load()
const listeners = new Set<() => void>()

export function setDB(next: DB) {
  db = next
  localStorage.setItem(KEY, JSON.stringify(db))
  listeners.forEach((l) => l())
}

export function update(fn: (d: DB) => void) {
  const next = structuredClone(db)
  fn(next)
  setDB(next)
}

export function useDB(): DB {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => db,
  )
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)

type Coll = 'people' | 'songs' | 'teams' | 'plans' | 'groups' | 'events' | 'checkins' | 'funds' | 'donations'

export function save<K extends Coll>(key: K, item: DB[K][number]) {
  update((d) => {
    const arr = d[key] as { id: string }[]
    const i = arr.findIndex((x) => x.id === item.id)
    if (i >= 0) arr[i] = item
    else arr.push(item)
  })
}

export function remove(key: Coll, id: string) {
  update((d) => {
    const rec = d as unknown as Record<string, { id: string }[]>
    rec[key] = rec[key].filter((x) => x.id !== id)
  })
}
