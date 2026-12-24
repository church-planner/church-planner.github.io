import type { DB } from '../types'
import { mentionParts } from './chat'

export type Notice =
  | { kind: 'request'; key: string; planId: string; title: string; date: string; role: string }
  | { kind: 'soon'; key: string; planId: string; title: string; date: string; time: string; role: string; days: number }
  | { kind: 'mention'; key: string; count: number; by: string; text: string }
  | { kind: 'chat'; key: string; count: number; by: string; text: string }
  | { kind: 'news'; key: string; title: string; date: string }
  | { kind: 'audition'; key: string; count: number }

const dayNumber = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000

/**
 * What the bell shows one person, most pressing first: requests to serve that still need an answer,
 * a service they are on within two days, unread chat messages that name them with @, other unread chat, then announcements from the last week.
 * `count` is what the red badge shows: only things that wait on the person (requests and unread chat).
 */
export function notices(
  db: Pick<DB, 'plans' | 'announcements'> & { messages?: DB['messages'] },
  opts: { personId?: string; userId: string; seen: string; today: string; inChat?: boolean; name?: string },
): { list: Notice[]; count: number } {
  const { personId, userId, seen, today } = opts
  const list: Notice[] = []
  const upcoming = db.plans.filter((p) => p.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))

  if (personId) {
    for (const p of upcoming)
      for (const a of p.assignments)
        if (a.personId === personId && a.status === 'pending')
          list.push({ kind: 'request', key: 'r' + a.id, planId: p.id, title: p.title, date: p.date, role: a.position })
    const next = upcoming.find((p) => p.assignments.some((a) => a.personId === personId && a.status === 'confirmed'))
    if (next) {
      const days = dayNumber(next.date) - dayNumber(today)
      const a = next.assignments.find((x) => x.personId === personId && x.status === 'confirmed')!
      if (days <= 2) list.push({ kind: 'soon', key: 's' + next.id, planId: next.id, title: next.title, date: next.date, time: next.callTime || next.time, role: a.position, days })
    }
  }
  const requests = list.filter((n) => n.kind === 'request').length

  const unread = opts.inChat ? [] : (db.messages ?? []).filter((m) => m.uid !== userId && m.at > seen).sort((a, b) => a.at.localeCompare(b.at))
  const short = (text: string) => text.replace(/\s+/g, ' ').slice(0, 90)
  const name = opts.name?.trim()
  const named = name ? unread.filter((m) => mentionParts(m.text, [name]).some((p) => p.who)) : []
  const call = named[named.length - 1]
  if (call) list.push({ kind: 'mention', key: 'mention', count: named.length, by: call.by, text: short(call.text) })
  const last = unread[unread.length - 1]
  if (last) list.push({ kind: 'chat', key: 'chat', count: unread.length, by: last.by, text: short(last.text) })

  const weekAgo = dayNumber(today) - 7
  for (const n of [...db.announcements].filter((a) => dayNumber(a.date) >= weekAgo && a.date <= today).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2))
    list.push({ kind: 'news', key: 'n' + n.id, title: n.title, date: n.date })

  return { list, count: requests + unread.length }
}
