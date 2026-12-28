import type { ChurchEvent, Person, Plan } from '../types'

export type CalKind = 'service' | 'rehearsal' | 'event' | 'birthday' | 'away'

export interface CalItem {
  key: string
  date: string
  /** HH:MM, or empty for all-day and undecided. */
  time: string
  kind: CalKind
  /** Service or event title, a person's name for a birthday, names for people away. */
  title: string
  planId?: string
  event?: ChurchEvent
  room?: string
  /** My position when I am on this service and have not declined. */
  role?: string
  /** When the team meets before a service I am on (HH:MM). */
  callTime?: string
  /** The service a rehearsal or other set time belongs to. */
  planTitle?: string
  pending?: boolean
  /** Concerns the signed-in person: a service they are on, a rehearsal, or a day they are away. */
  mine: boolean
}

const ORDER: Record<CalKind, number> = { away: 0, birthday: 1, service: 2, rehearsal: 2, event: 2 }
const name = (p: Person) => `${p.firstName} ${p.lastName}`.trim()
export const isRehearsal = (title: string) => /rehears|r[ée]p[ée]t|practi[cs]e/i.test(title)

/** The soonest rehearsal from today on: one on the calendar, or one set on a service ("Edit the hours"). */
export function nextRehearsal(db: { events: ChurchEvent[]; plans: Plan[] }, today: string) {
  const all = [
    ...db.events.filter((e) => isRehearsal(e.title)).map((e) => ({ date: e.date, start: e.start, title: e.title, planTitle: '' })),
    ...db.plans.flatMap((p) => (p.times ?? []).filter((x) => isRehearsal(x.label)).map((x) => ({ date: x.date, start: x.start, title: x.label, planTitle: p.title }))),
  ]
  return all.filter((x) => x.date >= today).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0]
}

/** Everything the calendar shows for one month ("YYYY-MM"), in day and time order. */
export function calendarItems(db: { plans: Plan[]; events: ChurchEvent[]; people: Person[] }, month: string, meId: string | undefined, admin: boolean): CalItem[] {
  const items: CalItem[] = []
  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()

  for (const p of db.plans) {
    if (!p.date.startsWith(month)) continue
    const a = meId ? p.assignments.find((x) => x.personId === meId && x.status !== 'declined') : undefined
    items.push({ key: 'plan' + p.id, date: p.date, time: p.time, kind: 'service', title: p.title, planId: p.id, role: a?.position, callTime: a ? p.callTime : undefined, pending: a?.status === 'pending', mine: !!a })
  }
  // Rehearsals and other times set on a service, unless the same slot is already on the calendar as an event.
  for (const p of db.plans) {
    for (const x of p.times ?? []) {
      if (!x.date?.startsWith(month)) continue
      const rehearsal = isRehearsal(x.label)
      if (db.events.some((e) => e.date === x.date && e.start === x.start && isRehearsal(e.title) === rehearsal)) continue
      const a = meId ? p.assignments.find((y) => y.personId === meId && y.status !== 'declined') : undefined
      items.push({ key: 'time' + p.id + x.id, date: x.date, time: x.start, kind: rehearsal ? 'rehearsal' : 'event', title: x.label, planId: p.id, planTitle: p.title, mine: !!a })
    }
  }
  for (const e of db.events) {
    if (!e.date.startsWith(month)) continue
    const rehearsal = isRehearsal(e.title)
    items.push({ key: 'event' + e.id, date: e.date, time: e.start, kind: rehearsal ? 'rehearsal' : 'event', title: e.title, event: e, room: e.room, mine: rehearsal,
      // An event that stands in for a service's own rehearsal says which service it is for.
      planTitle: db.plans.find((p) => (p.times ?? []).some((x) => x.date === e.date && x.start === e.start && isRehearsal(x.label) === rehearsal))?.title })
  }
  const away = new Map<string, string[]>()
  for (const p of db.people) {
    if (p.status === 'inactive') continue
    const day = Number(p.birthdate.slice(8, 10))
    if (/^\d{4}-\d{2}-\d{2}$/.test(p.birthdate) && p.birthdate.slice(5, 7) === month.slice(5) && day <= lastDay)
      items.push({ key: 'birthday' + p.id, date: `${month}-${p.birthdate.slice(8, 10)}`, time: '', kind: 'birthday', title: name(p), mine: false })
    for (const d of p.unavailable ?? []) {
      if (!d.startsWith(month)) continue
      if (p.id === meId) items.push({ key: 'away-me' + d, date: d, time: '', kind: 'away', title: '', mine: true })
      else if (admin) away.set(d, [...(away.get(d) ?? []), name(p)])
    }
  }
  for (const [d, names] of away) items.push({ key: 'away' + d, date: d, time: '', kind: 'away', title: names.sort().join(', '), mine: false })

  return items.sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind] || a.time.localeCompare(b.time) || a.title.localeCompare(b.title))
}
