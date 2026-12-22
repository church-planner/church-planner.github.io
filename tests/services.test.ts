import { describe, expect, it } from 'vitest'
import { daysUntil, groupPlans, planSummary, takePlans } from '../src/logic/services'
import type { Plan } from '../src/types'

const plan = (date: string, extra: Partial<Plan> = {}): Plan => ({ id: date, date, time: '09:00', title: 'Service', series: '', items: [], assignments: [], ...extra })

describe('services list', () => {
  // Monday 21 December 2026: the week runs Sunday 20 to Saturday 26.
  const today = '2026-12-21'

  it('groups by this week, next week, then month', () => {
    const groups = groupPlans(['2026-12-23', '2026-12-26', '2026-12-27', '2026-12-31', '2027-01-03', '2027-01-10', '2027-02-07'].map((d) => plan(d)), today)
    expect(groups.map((g) => [g.key, g.plans.length])).toEqual([['this-week', 2], ['next-week', 2], ['2027-01', 2], ['2027-02', 1]])
  })

  it('groups past services by month only', () => {
    const groups = groupPlans(['2026-12-20', '2026-12-13', '2026-11-29'].map((d) => plan(d)), today, false)
    expect(groups.map((g) => g.key)).toEqual(['2026-12', '2026-11'])
  })

  it('cuts the list to a number of services', () => {
    const groups = groupPlans(['2026-12-23', '2026-12-27', '2026-12-30', '2027-01-03'].map((d) => plan(d)), today)
    expect(takePlans(groups, 2).map((g) => [g.key, g.plans.length])).toEqual([['this-week', 1], ['next-week', 1]])
  })

  it('counts days and answers', () => {
    expect(daysUntil('2026-12-23', today)).toBe(2)
    expect(daysUntil('2027-03-14', '2027-03-13')).toBe(1)
    const s = planSummary(
      plan('2026-12-23', {
        items: [{ id: 'a', type: 'song', songId: 's' }, { id: 'c', type: 'song' }, { id: 'b', type: 'header' }] as Plan['items'],
        assignments: [{ status: 'confirmed' }, { status: 'pending' }, { status: 'pending' }, { status: 'declined' }] as Plan['assignments'],
      }),
    )
    expect(s).toEqual({ total: 4, confirmed: 1, pending: 2, declined: 1, songs: 1 })
  })
})
