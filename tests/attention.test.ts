import { describe, expect, it } from 'vitest'
import { attentionLines } from '../src/logic/attention'
import type { Assignment, Person, Plan } from '../src/types'

const person = (id: string, unavailable: string[] = []): Person => ({ id, firstName: id, lastName: '', email: '', phone: '', birthdate: '', status: 'member', household: '', notes: '', unavailable })
const a = (personId: string, status: Assignment['status']): Assignment => ({ id: personId + status, personId, teamId: '', position: '', status })
const plan = (id: string, date: string, assignments: Assignment[], songs = 1): Plan => ({
  id, date, time: '09:00', title: id, series: '', assignments,
  items: Array.from({ length: songs }, (_, i) => ({ id: `${id}${i}`, type: 'song' as const, title: 's', songId: 's', minutes: 4, notes: '' })),
})
const kinds = (plans: Plan[], people: Person[] = []) => attentionLines(plans, people, '2026-12-20').map((l) => `${l.plan.id}:${l.kind}:${l.count}`)

describe('needs your attention', () => {
  it('is empty when everyone has accepted', () => {
    expect(kinds([plan('sun', '2026-12-27', [a('x', 'confirmed')])])).toEqual([])
  })
  it('reports declines and missing answers with their counts', () => {
    expect(kinds([plan('sun', '2026-12-27', [a('x', 'declined'), a('y', 'pending'), a('z', 'pending')])])).toEqual(['sun:declined:1', 'sun:pending:2'])
  })
  it('flags a service with nobody scheduled, and one with no songs', () => {
    expect(kinds([plan('wed', '2026-12-23', [])])).toEqual(['wed:empty:0'])
    expect(kinds([plan('wed', '2026-12-23', [a('x', 'confirmed')], 0)])).toEqual(['wed:nosongs:0'])
  })
  it('flags someone scheduled on a day they said they cannot serve, unless they already declined', () => {
    const people = [person('x', ['2026-12-27']), person('y', ['2026-12-27'])]
    const lines = attentionLines([plan('sun', '2026-12-27', [a('x', 'confirmed'), a('y', 'declined')])], people, '2026-12-20')
    expect(lines.map((l) => l.kind)).toEqual(['declined', 'unavailable'])
    expect(lines[1].names).toBe('x')
  })
  it('lists the nearest service first and ignores the past and anything beyond two weeks', () => {
    const plans = [plan('far', '2027-02-01', []), plan('later', '2026-12-30', []), plan('soon', '2026-12-21', []), plan('past', '2026-12-01', [])]
    expect(kinds(plans)).toEqual(['soon:empty:0', 'later:empty:0'])
  })
})
