import type { Plan } from '../types'

export interface Serving {
  planId: string
  date: string
  title: string
  position: string
  pending: boolean
  /** How many upcoming services the person is on, this one included. */
  upcoming: number
}

/** For each person, the nearest upcoming service they are on (declined ones do not count). */
export function nextServing(plans: Plan[], today: string): Map<string, Serving> {
  const out = new Map<string, Serving>()
  const upcoming = plans.filter((p) => p.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  for (const plan of upcoming) {
    const seen = new Set<string>()
    for (const a of plan.assignments) {
      if (a.status === 'declined' || seen.has(a.personId)) continue
      seen.add(a.personId)
      const have = out.get(a.personId)
      if (have) have.upcoming++
      else out.set(a.personId, { planId: plan.id, date: plan.date, title: plan.title, position: a.position, pending: a.status === 'pending', upcoming: 1 })
    }
  }
  return out
}
