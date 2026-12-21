import { describe, expect, it } from 'vitest'
import { calendarItems } from '../src/logic/calendar'
import type { ChurchEvent, Person, Plan } from '../src/types'

const person = (id: string, firstName: string, extra: Partial<Person> = {}): Person =>
  ({ id, firstName, lastName: '', email: '', phone: '', birthdate: '', status: 'member', household: '', notes: '', ...extra })
const plan = (id: string, date: string, time: string, assignments: Plan['assignments'] = []): Plan =>
  ({ id, date, time, title: 'Service ' + id, series: '', items: [], assignments })
const event = (id: string, title: string, date: string, start: string): ChurchEvent => ({ id, title, date, start, end: '', room: '', description: '' })

const db = {
  plans: [
    plan('a', '2026-12-27', '09:00', [{ id: '1', personId: 'me', teamId: '', position: 'Drums', status: 'pending' }]),
    plan('b', '2026-12-23', '19:00', [{ id: '2', personId: 'me', teamId: '', position: 'Piano', status: 'declined' }]),
    plan('c', '2027-01-03', '09:00'),
  ],
  events: [event('r', 'Christmas rehearsal', '2026-12-23', '15:00'), event('p', 'Picnic', '2026-12-23', '12:00')],
  people: [
    person('me', 'Deo', { unavailable: ['2026-12-30', '2027-01-02'] }),
    person('h', 'Henock', { unavailable: ['2026-12-30'], birthdate: '1999-12-05' }),
    person('g', 'Grady', { unavailable: ['2026-12-30'], birthdate: '2000-02-30' }),
    person('x', 'Gone', { status: 'inactive', birthdate: '1990-12-09' }),
  ],
}

describe('calendar', () => {
  it('lists the month in day and time order with the right kinds', () => {
    const list = calendarItems(db, '2026-12', 'me', true)
    expect(list.map((i) => `${i.date.slice(8)} ${i.kind} ${i.title}`)).toEqual([
      '05 birthday Henock', '23 event Picnic', '23 rehearsal Christmas rehearsal', '23 service Service b',
      '27 service Service a', '30 away ', '30 away Grady, Henock',
    ])
  })
  it('marks what concerns me: services I have not declined, rehearsals, my days away', () => {
    const mine = calendarItems(db, '2026-12', 'me', true).filter((i) => i.mine)
    expect(mine.map((i) => i.key)).toEqual(['eventr', 'plana', 'away-me2026-12-30'])
    expect(mine[1]).toMatchObject({ role: 'Drums', pending: true })
  })
  it('shows other people\u2019s days away to administrators only', () => {
    expect(calendarItems(db, '2026-12', 'me', false).filter((i) => i.kind === 'away').map((i) => i.title)).toEqual([''])
  })
})
