import { describe, expect, it } from 'vitest'
import { realCheckIns, sameFamily, ageMonths, birthdayNear, checkInRows, missedLately, recentDays, cleanFamily, defaultSettings, makeCode, matchFamilies, roomFor, serviceChoices, type Family, type KidsData } from '../src/logic/kids'

const child = (id: string, first: string, birth: string, extra = {}) => ({ id, first, last: 'Mwangi', birth, roomId: '', allergies: '', notes: '', ...extra })
const family: Family = {
  id: 'f1', name: 'Mwangi', pickup: '', created: '2026-12-01',
  guardians: [{ name: 'Grace Mwangi', phone: '(555) 010-1234' }],
  children: [child('a', 'Amani', '2019-03-14'), child('z', 'Zuri', '2022-09-02'), child('t', 'Teen', '2010-01-01')],
}
const data = (checkins: KidsData['checkins'] = []): KidsData => ({ settings: defaultSettings(), families: [family], checkins })
const bytes = (...sets: number[][]) => { let i = 0; return () => new Uint8Array(sets[Math.min(i++, sets.length - 1)]) }

describe('age and rooms', () => {
  it('counts whole months and waits for the birthday', () => {
    expect(ageMonths('2020-12-29', '2026-12-28')).toBe(71)
    expect(ageMonths('2020-12-29', '2026-12-29')).toBe(72)
    expect(ageMonths('2026-11-30', '2026-12-29')).toBe(0)
  })
  it('refuses missing, malformed and future birth dates', () => {
    expect(ageMonths('', '2026-12-29')).toBeNull()
    expect(ageMonths('29/12/2020', '2026-12-29')).toBeNull()
    expect(ageMonths('2027-01-01', '2026-12-29')).toBeNull()
  })
  it('places a child by age, unless a room was chosen for them', () => {
    const rooms = defaultSettings().rooms
    expect(roomFor(family.children[0], rooms, '2026-12-29')?.name).toBe('Elementary')
    expect(roomFor(family.children[1], rooms, '2026-12-29')?.name).toBe('Preschool')
    expect(roomFor({ birth: '2022-09-02', roomId: 'nursery' }, rooms, '2026-12-29')?.name).toBe('Nursery')
    expect(roomFor(family.children[2], rooms, '2026-12-29')).toBeNull()
  })
})

describe('pickup codes', () => {
  it('uses only characters that are hard to misread', () => {
    for (let i = 0; i < 200; i++) expect(makeCode(new Set())).toMatch(/^[A-HJKMNP-Z2-9]{4}$/)
  })
  it('never repeats a code already in use', () => {
    expect(makeCode(new Set(['AAAA']), bytes([0, 0, 0, 0], [1, 1, 1, 1]))).toBe('BBBB')
  })
})

describe('services', () => {
  const services = defaultSettings().services
  it('preselects the service about to start, then the one still running', () => {
    expect(serviceChoices(services, 0, 8 * 60 + 40).pick).toBe('0 09:00')
    expect(serviceChoices(services, 0, 10 * 60 + 10).pick).toBe('0 09:00')
    expect(serviceChoices(services, 0, 10 * 60 + 30).pick).toBe('0 11:00')
    expect(serviceChoices(services, 0, 15 * 60).pick).toBe('0 11:00')
  })
  it('offers a special event on a day with no service', () => {
    expect(serviceChoices(services, 2, 600)).toEqual({ list: ['0 09:00', '0 11:00', 'special'], pick: 'special' })
  })
})

describe('finding a family', () => {
  it('matches the family, a parent, a child or part of the phone number', () => {
    for (const q of ['mwan', 'grace', 'zuri', '0101', '555-010'])
      expect(matchFamilies([family], q).map((f) => f.id)).toEqual(['f1'])
  })
  it('shows nothing for one letter, two digits or a stranger', () => {
    for (const q of ['m', ' ', '55', 'okafor']) expect(matchFamilies([family], q)).toEqual([])
  })
})

describe('registering a family', () => {
  it('fills in the family name for children and drops empty guardians', () => {
    const { family: f, problem } = cleanFamily({ ...family, name: ' Mwangi ', guardians: [...family.guardians, { name: '', phone: '' }], children: [child('a', ' Amani ', '2019-03-14', { last: '' })] }, '2026-12-29')
    expect(problem).toBe('')
    expect(f.guardians).toHaveLength(1)
    expect(f.children[0]).toMatchObject({ first: 'Amani', last: 'Mwangi' })
  })
  it('names what is missing', () => {
    expect(cleanFamily({ ...family, name: '' }, '2026-12-29').problem).toBe('name')
    expect(cleanFamily({ ...family, guardians: [{ name: 'Grace', phone: '12' }] }, '2026-12-29').problem).toBe('guardian')
    expect(cleanFamily({ ...family, children: [child('a', 'Amani', '')] }, '2026-12-29').problem).toBe('child')
    expect(cleanFamily({ ...family, children: [] }, '2026-12-29').problem).toBe('child')
  })
})

describe('team helpers', () => {
  const row = (childId: string, date: string) => ({ id: childId + date, childId, familyId: 'f1', date, service: 'special', roomId: 'x', code: 'ABCD', inAt: date, outAt: '', outHow: '' as const, outBy: '' })
  it('spots a birthday a few days either side, across the new year', () => {
    expect(birthdayNear('2019-03-14', '2026-03-12')).toBe(true)
    expect(birthdayNear('2019-03-14', '2026-03-17')).toBe(true)
    expect(birthdayNear('2019-03-14', '2026-03-18')).toBe(false)
    expect(birthdayNear('2020-01-02', '2026-12-31')).toBe(true)
    expect(birthdayNear('', '2026-12-31')).toBe(false)
  })
  it('lists children who stopped coming, longest away first, and never one who has not come at all', () => {
    const d = { families: [family], checkins: [row('a', '2026-11-22'), row('z', '2026-12-06'), row('z', '2026-12-27')] }
    expect(missedLately(d, '2026-12-29').map((m) => [m.child.id, m.last])).toEqual([['a', '2026-11-22']])
    expect(missedLately({ ...d, checkins: [row('a', '2026-12-01'), row('z', '2026-12-06')] }, '2026-12-29').map((m) => m.child.id)).toEqual(['a', 'z'])
  })
  it('leaves out a check-in that was undone as a mistake', () => {
    const rows = [row('a', '2026-12-01'), { ...row('z', '2026-12-01'), outAt: 'x', outHow: 'mistake' as const }]
    expect(realCheckIns(rows).map((r) => r.childId)).toEqual(['a'])
  })
  it('finds a family already registered with the same phone, however it is typed', () => {
    const draft = { ...family, id: 'new', guardians: [{ name: 'Someone', phone: family.guardians[0].phone.replace(/\D/g, '') }] }
    expect(sameFamily([family], draft)?.id).toBe(family.id)
    expect(sameFamily([family], { ...draft, guardians: [{ name: 'Someone', phone: '555' }] })).toBeUndefined()
    expect(sameFamily([family], family)).toBeUndefined()
  })
  it('sums up recent days, counting a child once and a new family on its first day only', () => {
    const d = { families: [family], checkins: [row('a', '2026-12-01'), row('z', '2026-12-01'), row('a', '2026-12-08')] }
    expect(recentDays(d)).toEqual([{ date: '2026-12-08', children: 1, firstTime: 0 }, { date: '2026-12-01', children: 2, firstTime: 1 }])
  })
})

describe('checking in', () => {
  const ids = () => { let n = 0; return () => `c${++n}` }
  it('gives brothers and sisters one code and each their own room', () => {
    const rows = checkInRows(data(), family, new Set(['a', 'z']), '0 09:00', '2026-12-29', 'now', ids(), bytes([0, 1, 2, 3]))
    expect(rows.map((r) => [r.childId, r.roomId, r.code])).toEqual([['a', 'elementary', 'ABCD'], ['z', 'preschool', 'ABCD']])
  })
  it('reuses the family code for a child who arrives later, and skips a child already in', () => {
    const first = checkInRows(data(), family, new Set(['a']), '0 09:00', '2026-12-29', 'now', ids(), bytes([0, 1, 2, 3]))
    const later = checkInRows(data(first), family, new Set(['a', 'z']), '0 09:00', '2026-12-29', 'later', ids(), bytes([5, 5, 5, 5]))
    expect(later.map((r) => [r.childId, r.code])).toEqual([['z', 'ABCD']])
  })
  it('does not check in a child no room takes', () => {
    expect(checkInRows(data(), family, new Set(['t']), '0 09:00', '2026-12-29', 'now', ids())).toEqual([])
  })
})
