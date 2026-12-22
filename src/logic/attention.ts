import type { Person, Plan } from '../types'

export interface AttentionLine {
  key: string
  tone: 'red' | 'amber'
  /** What is wrong; `count` and `names` fill the message. */
  kind: 'declined' | 'pending' | 'unavailable' | 'empty' | 'nosongs'
  count: number
  names: string
  plan: Plan
  edit: boolean
}

/** What an administrator should deal with, nearest service first, within `days` of `today`. */
export function attentionLines(plans: Plan[], people: Person[], today: string, days = 14): AttentionLine[] {
  const end = new Date(today + 'T00:00:00Z')
  end.setUTCDate(end.getUTCDate() + days)
  const limit = end.toISOString().slice(0, 10)
  const byId = new Map(people.map((p) => [p.id, p]))
  const lines: AttentionLine[] = []
  const upcoming = plans.filter((p) => p.date >= today && p.date <= limit).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  for (const plan of upcoming) {
    const count = (s: string) => plan.assignments.filter((a) => a.status === s).length
    const add = (kind: AttentionLine['kind'], tone: AttentionLine['tone'], n: number, edit = false, names = '') =>
      lines.push({ key: plan.id + kind, tone, kind, count: n, names, plan, edit })
    if (count('declined')) add('declined', 'red', count('declined'))
    // Scheduled on a day the person said they cannot serve (and they have not declined yet).
    const away = plan.assignments.filter((a) => a.status !== 'declined' && byId.get(a.personId)?.unavailable?.includes(plan.date))
    if (away.length) add('unavailable', 'red', away.length, true, away.map((a) => byId.get(a.personId)!.firstName).join(', '))
    if (count('pending')) add('pending', 'amber', count('pending'))
    if (!plan.assignments.length) add('empty', 'amber', 0, true)
    else if (!plan.items.some((i) => i.type === 'song' && i.songId)) add('nosongs', 'amber', 0, true)
  }
  return lines
}
