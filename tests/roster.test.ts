import { describe, expect, it } from 'vitest'
import { openSpots, roster } from '../src/logic/roster'
import type { Assignment, Team } from '../src/types'

const teams: Team[] = [
  { id: 'band', name: 'Band', positions: ['Keys', 'Drums', 'Bass'] },
  { id: 'vocals', name: 'Vocals', positions: ['Lead', 'Soprano'] },
  { id: 'empty', name: 'No roles', positions: [] },
]
const a = (id: string, teamId: string, position: string, status: Assignment['status'] = 'pending'): Assignment => ({ id, personId: 'p' + id, teamId, position, status })

describe('service roster', () => {
  it('lists every role and marks the ones nobody holds as open', () => {
    const r = roster({ assignments: [a('1', 'band', 'Keys', 'confirmed'), a('2', 'vocals', 'Lead')] }, teams)
    expect(r.map((t) => t.name)).toEqual(['Band', 'Vocals'])
    expect(r[0].slots.map((s) => [s.position, s.open])).toEqual([['Keys', false], ['Drums', true], ['Bass', true]])
    expect(openSpots(r)).toBe(3)
  })
  it('treats a declined role as open until someone else takes it', () => {
    const declined = roster({ assignments: [a('1', 'band', 'Keys', 'declined')] }, teams)
    expect(declined[0].slots[0]).toMatchObject({ open: true, people: [{ id: '1' }] })
    const replaced = roster({ assignments: [a('1', 'band', 'Keys', 'declined'), a('2', 'band', 'Keys')] }, teams)
    expect(replaced[0].slots[0].open).toBe(false)
  })
  it('keeps typed roles and people from a deleted team', () => {
    const r = roster({ assignments: [a('1', 'band', 'Guitar'), a('2', 'gone', 'Usher')] }, teams)
    expect(r[0].slots.map((s) => s.position)).toEqual(['Keys', 'Drums', 'Bass', 'Guitar'])
    expect(r.at(-1)).toMatchObject({ teamId: '', slots: [{ position: 'Usher', open: false }] })
  })
  it('is empty when there are no teams and nobody is scheduled', () => {
    expect(roster({ assignments: [] }, [])).toEqual([])
  })
})

describe('roles filled only now and then', () => {
  const teams = [{ id: 't', name: 'Service', positions: ['Prayer', 'Offering'], optional: ['Offering'] }]
  it('are not an open spot when nobody holds them', () => {
    expect(openSpots(roster({ assignments: [] }, teams))).toBe(1)
  })
  it('still show when someone is scheduled in them', () => {
    const r = roster({ assignments: [{ id: 'a', personId: 'p', teamId: 't', position: 'Offering', status: 'pending' }] }, teams)
    expect(r[0].slots.map((s) => s.position)).toEqual(['Prayer', 'Offering'])
  })
})
