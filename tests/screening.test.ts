import { expect, it } from 'vitest'
import { toggleStep } from '../src/logic/screening'

it('requires consent before starting and an explicit final approval', () => {
  expect(toggleStep(0, 4)).toBe(0)
  expect(toggleStep(63, 128)).toBe(63)
  const ready = [1,2,4,8,16,32,64].reduce(toggleStep, 0)
  expect(ready).toBe(127)
  expect(toggleStep(ready, 128)).toBe(255)
})

it('reopens approval if any check is undone without losing other work', () => {
  for (const flag of [1,2,4,8,16,32,64,128])
    expect(toggleStep(255, flag)).toBe(127 & ~flag)
})
