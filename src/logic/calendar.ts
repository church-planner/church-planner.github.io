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
  pending?: boolean
  /** Concerns the signed-in person: a service they are on, a rehearsal, or a day they are away. */
  mine: boolean
}

const ORDER: Record<CalKind, number> = { away: 0, birthday: 1, service: 2, rehearsal: 2, event: 2 }
const name = (p: Person) => `${p.firstName} ${p.lastName}`.trim()
export const isRehearsal = (title: string) => /rehears|r[ée]p[ée]t|practi[cs]e/i.test(title)

/** Everything the calendar shows for one month ("YYYY-MM"), in day and time order. */
export function calendarItems(db: { plans: Plan[]; events: ChurchEvent[]; people: Person[] }, month: string, meId: string | undefined, admin: boolean): CalItem[] {
  const items: CalItem[] = []
  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()

  for (const p of db.plans) {
    if (!p.date.startsWith(month)) continue
    const a = meId ? p.assignments.find((x) => x.personId === meId && x.status !== 'declined') : undefined
    items.push({ key: 'plan' + p.id, date: p.date, time: p.time, kind: 'service', title: p.title, planId: p.id, role: a?.position, pending: a?.status === 'pending', mine: !!a })
  }
  for (const e of db.events) {
    if (!e.date.startsWith(month)) continue
    const rehearsal = isRehearsal(e.title)
    items.push({ key: 'event' + e.id, date: e.date, time: e.start, kind: rehearsal ? 'rehearsal' : 'event', title: e.title, event: e, room: e.room, mine: rehearsal })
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
