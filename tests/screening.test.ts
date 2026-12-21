import { expect, it } from 'vitest'
import { matchesActivity, approvalRemoved, toggleStep, reviewChange } from '../src/logic/screening'

it('requires consent before starting and an explicit final approval', () => {
  expect(toggleStep(0, 4)).toBe(0)
  expect(toggleStep(63, 128)).toBe(63)
  const ready = [1,2,4,8,16,32,64].reduce((steps, flag) => toggleStep(steps, flag), 0)
  expect(ready).toBe(127)
  expect(toggleStep(ready, 128)).toBe(255)
})

it('reopens approval if any check is undone without losing other work', () => {
  for (const flag of [2,4,8,16,32,64,128])
    expect(toggleStep(255, flag)).toBe(127 & ~flag)
})

it('resets consent and never restores stale checks on renewal', () => {
  expect(toggleStep(255, 1)).toBe(0)
  expect(toggleStep(126, 1)).toBe(1)
  expect(toggleStep(0, 1)).toBe(1)
})

it('a hold removes approval and resolution requires a separate decision', () => {
  const hold = reviewChange(255, false)
  expect(hold).toEqual({ steps: 127, held: true })
  expect(toggleStep(hold.steps, 128, hold.held)).toBe(127)
  const resolved = reviewChange(hold.steps, hold.held)
  expect(resolved).toEqual({ steps: 127, held: false })
  expect(toggleStep(resolved.steps, 128, resolved.held)).toBe(255)
})

it('shows indirect approval changes in the relevant history filters', () => {
  const hold = { actor:'admin', email:null, at:'', before:255, after:127, review:true }
  expect(approvalRemoved(hold)).toBe(true)
  expect(matchesActivity(hold, -1)).toBe(true)
  expect(matchesActivity(hold, 128)).toBe(true)
  expect(matchesActivity(hold, 2)).toBe(false)
  const reset = { ...hold, after:0, review:null }
  for (const bit of [1,2,4,8,16,32,64,128]) expect(matchesActivity(reset, bit)).toBe(true)
  expect(matchesActivity(reset, -1)).toBe(false)
  const resolved = { ...hold, before:127, review:false }
  expect(matchesActivity(resolved, -1)).toBe(true)
  expect(matchesActivity(resolved, 128)).toBe(false)
})

it('enforces screening invariants for every possible valid checklist state', () => {
  for (let steps = 0; steps <= 255; steps++) {
    if (steps > 127 && steps !== 255) continue
    for (const held of [true, false]) {
      if (held && steps === 255) continue
      for (const bit of [1,2,4,8,16,32,64,128]) {
        const next = toggleStep(steps, bit, held)
        if (next === 255) expect([steps, bit, held]).toEqual([127, 128, false])
        if (steps & 1 && bit === 1) expect(next).toBe(0)
        if (!(steps & 1)) expect(next).toBe(bit === 1 ? 1 : steps)
      }
    }
  }
})

it('includes approval policy and pending decisions in approval history', () => {
  const item = { before:127, after:127, actor:'admin', at:'', email:null, review:null }
  for (const action of ['first','cancel','dual_on','dual_off','second'] as const) {
    expect(matchesActivity({...item, action}, 128)).toBe(true)
    expect(matchesActivity({...item, action}, -1)).toBe(false)
  }
  expect(matchesActivity({...item, action:'step', cancelled:true}, 128)).toBe(true)
})
