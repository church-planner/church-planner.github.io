import { describe, expect, it } from 'vitest'
import { nextServing } from '../src/logic/people'
import type { Plan } from '../src/types'

const plan = (date: string, who: [string, string, string][]): Plan => ({
  id: date, date, time: '09:00', title: 'Service ' + date, series: '', items: [],
  assignments: who.map(([personId, position, status], i) => ({ id: date + i, personId, teamId: 't', position, status })) as Plan['assignments'],
})

describe('people', () => {
  it('finds each person\'s next service and skips declined and past ones', () => {
    const next = nextServing(
      [
        plan('2026-12-27', [['deo', 'Drums', 'pending'], ['dan', 'Lead', 'confirmed']]),
        plan('2026-12-20', [['deo', 'Piano', 'confirmed']]),
        plan('2026-12-23', [['deo', 'Bass', 'declined'], ['dan', 'Lead', 'confirmed'], ['dan', 'Piano', 'confirmed']]),
      ],
      '2026-12-21',
    )
    expect(next.get('deo')).toMatchObject({ date: '2026-12-27', position: 'Drums', pending: true, upcoming: 1 })
    expect(next.get('dan')).toMatchObject({ date: '2026-12-23', position: 'Lead', pending: false, upcoming: 2 })
    expect(next.has('nobody')).toBe(false)
  })
})
