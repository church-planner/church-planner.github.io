import { describe, expect, it } from 'vitest'
import { applySheet, monthByMember, monthTotal, parseAmount } from '../src/logic/cotisations'
import type { Donation } from '../src/types'

const entry = (id: string, personId: string, amount: number, date: string): Donation => ({ id, personId, fundId: '', amount, date, method: '', note: '' })

describe('amount box', () => {
  it('treats an empty box as nothing recorded and 0 as a recorded zero', () => {
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('   ')).toBeNull()
    expect(parseAmount('0')).toBe(0)
  })
  it('accepts whole amounts and up to two decimals, with a dot or a comma', () => {
    expect(parseAmount('20')).toBe(20)
    expect(parseAmount(' 12.5 ')).toBe(12.5)
    expect(parseAmount('12,50')).toBe(12.5)
  })
  it('rejects anything that is not a plain positive amount', () => {
    for (const bad of ['-5', 'abc', '1.234', '1e3', '=1+1', '10 000', '$5']) expect(parseAmount(bad)).toBeNaN()
  })
})

describe('monthly sheet', () => {
  // The scenario from the review: Alex 20 and Sam 15 in January, Alex 10 in February.
  let list: Donation[] = []
  list = applySheet(list, '2026-01', [{ personId: 'alex', amount: 20 }, { personId: 'sam', amount: 15 }])
  list = applySheet(list, '2026-02', [{ personId: 'alex', amount: 10 }])

  it('adds up each month separately', () => {
    expect(monthTotal(list, '2026-01')).toBe(35)
    expect(monthTotal(list, '2026-02')).toBe(10)
    expect(monthTotal(list, '2026-03')).toBe(0)
  })
  it('changing one amount changes only that entry', () => {
    const next = applySheet(list, '2026-01', [{ personId: 'sam', amount: 18 }])
    expect(monthTotal(next, '2026-01')).toBe(38)
    expect(monthTotal(next, '2026-02')).toBe(10)
    expect(next).toHaveLength(3)
  })
  it('clearing a box removes the entry and leaves other months alone', () => {
    const next = applySheet(applySheet(list, '2026-01', [{ personId: 'sam', amount: 18 }]), '2026-01', [{ personId: 'alex', amount: null }])
    expect(monthTotal(next, '2026-01')).toBe(18)
    expect(monthTotal(next, '2026-02')).toBe(10)
    expect(monthByMember(next, '2026-01').has('alex')).toBe(false)
  })
  it('saving the same sheet twice never counts twice', () => {
    const once = applySheet([], '2026-01', [{ personId: 'alex', amount: 20 }])
    const twice = applySheet(once, '2026-01', [{ personId: 'alex', amount: 20 }])
    expect(twice).toHaveLength(1)
    expect(monthTotal(twice, '2026-01')).toBe(20)
    expect(once[0].id).toBe('cot-2026-01-alex')
  })
  it('folds several older entries for one member into a single entry with the new amount', () => {
    const old = [entry('a', 'alex', 5, '2026-01-03'), entry('b', 'alex', 7, '2026-01-20'), entry('c', 'sam', 4, '2026-01-09')]
    expect(monthByMember(old, '2026-01').get('alex')).toBe(12)
    const next = applySheet(old, '2026-01', [{ personId: 'alex', amount: 30 }])
    expect(next.filter((d) => d.personId === 'alex')).toHaveLength(1)
    expect(monthTotal(next, '2026-01')).toBe(34)
  })
  it('records a zero as an entry, which is different from no entry', () => {
    const next = applySheet([], '2026-01', [{ personId: 'alex', amount: 0 }])
    expect(next).toHaveLength(1)
    expect(monthByMember(next, '2026-01').get('alex')).toBe(0)
  })
  it('does not modify the list it was given', () => {
    const before = JSON.stringify(list)
    applySheet(list, '2026-01', [{ personId: 'alex', amount: 99 }, { personId: 'sam', amount: null }])
    expect(JSON.stringify(list)).toBe(before)
  })
})
