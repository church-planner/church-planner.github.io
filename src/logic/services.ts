import type { Plan } from '../types'

export interface PlanGroup {
  /** 'this-week', 'next-week' or a month as YYYY-MM. */
  key: string
  kind: 'this-week' | 'next-week' | 'month'
  plans: Plan[]
}

const utc = (d: string) => new Date(d + 'T00:00:00Z')
const ymd = (d: Date) => d.toISOString().slice(0, 10)

/** Whole days from `today` to `date` (negative when past). */
export const daysUntil = (date: string, today: string) => Math.round((utc(date).getTime() - utc(today).getTime()) / 86400000)

/** The Sunday that starts the week containing `date`. */
function weekStart(date: string) {
  const d = utc(date)
  d.setUTCDate(d.getUTCDate() - d.getUTCDay())
  return ymd(d)
}

/** Splits plans (already in display order) into This week, Next week, then one group per month. */
export function groupPlans(plans: Plan[], today: string, weeks = true): PlanGroup[] {
  const thisWeek = weekStart(today)
  const next = utc(thisWeek)
  next.setUTCDate(next.getUTCDate() + 7)
  const nextWeek = ymd(next)
  const groups: PlanGroup[] = []
  for (const p of plans) {
    const w = weekStart(p.date)
    const kind = weeks && w === thisWeek ? 'this-week' : weeks && w === nextWeek ? 'next-week' : 'month'
    const key = kind === 'month' ? p.date.slice(0, 7) : kind
    const last = groups[groups.length - 1]
    if (last?.key === key) last.plans.push(p)
    else groups.push({ key, kind, plans: [p] })
  }
  return groups
}

/** Keeps the first `limit` plans across groups, dropping groups left empty. */
export function takePlans(groups: PlanGroup[], limit: number): PlanGroup[] {
  const out: PlanGroup[] = []
  let left = limit
  for (const g of groups) {
    if (left <= 0) break
    out.push({ ...g, plans: g.plans.slice(0, left) })
    left -= g.plans.length
  }
  return out
}

export function planSummary(plan: Plan) {
  const n = (s: string) => plan.assignments.filter((a) => a.status === s).length
  return {
    total: plan.assignments.length,
    confirmed: n('confirmed'),
    pending: n('pending'),
    declined: n('declined'),
    songs: plan.items.filter((i) => i.type === 'song' && i.songId).length,
  }
}

/** Signed difference in minutes. An earlier end time means the following day. */
export function serviceTiming(plan: Pick<Plan, 'time' | 'endTime' | 'items'>) {
  const planned = plan.items.reduce((sum, item) =>
    item.type === 'header' ? sum : sum + Math.max(0, Number(item.minutes) || 0), 0)
  const minutes = (value = '') => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : NaN
  const duration = (minutes(plan.endTime) - minutes(plan.time) + 1440) % 1440
  return { planned, duration: duration || null, difference: duration ? planned - duration : null }
}
