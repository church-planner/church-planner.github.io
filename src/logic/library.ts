import type { Plan, Song } from '../types'

export interface Usage {
  /** Times the song was on a service up to today. */
  count: number
  /** Most recent service date up to today, or ''. */
  last: string
  /** Nearest service date after today, or ''. */
  next: string
}

export function songUsage(plans: Plan[], today: string): Map<string, Usage> {
  const usage = new Map<string, Usage>()
  for (const plan of plans)
    for (const item of plan.items) {
      if (!item.songId) continue
      const u = usage.get(item.songId) ?? { count: 0, last: '', next: '' }
      if (plan.date >= today) {
        if (!u.next || plan.date < u.next) u.next = plan.date
      } else {
        u.count++
        if (plan.date > u.last) u.last = plan.date
      }
      usage.set(item.songId, u)
    }
  return usage
}

/** The nearest service from today that has songs chosen, with those songs in order. */
export function nextSetlist(plans: Plan[], songs: Song[], today: string): { plan: Plan; songs: Song[] } | null {
  const byId = new Map(songs.map((s) => [s.id, s]))
  const upcoming = plans.filter((p) => p.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  for (const plan of upcoming) {
    const set = plan.items.map((i) => (i.songId ? byId.get(i.songId) : undefined)).filter((s): s is Song => !!s)
    if (set.length) return { plan, songs: set }
  }
  return null
}
