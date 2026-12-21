import { expect, it } from 'vitest'
import { toggleStep, reviewChange } from '../src/logic/screening'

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
