import type { CheckIn } from '../types'

// Count distinct recorded sessions. An unanswered assignment is not proof of attendance.
export function attendanceSummary(rows: CheckIn[], personId: string, today: string) {
  const sessions = new Map<string, CheckIn>()
  for (const row of rows) {
    if (row.personId === personId && row.date <= today)
      sessions.set(row.kind + '/' + row.sessionId, row)
  }
  const records = [...sessions.values()].sort((a,b) => b.date.localeCompare(a.date))
  function count(kind: CheckIn['kind']) {
    const marked = records.filter(r => r.kind === kind)
    const attended = marked.filter(r => r.status === 'present' || r.status === 'late')
    return { attended: attended.length, recorded: marked.length, last: attended[0]?.date }
  }
  return { service: count('service'), rehearsal: count('rehearsal') }
}
