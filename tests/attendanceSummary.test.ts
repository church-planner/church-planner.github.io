import { expect, it } from 'vitest'
import { attendanceSummary } from '../src/logic/attendanceSummary'
import type { CheckIn } from '../src/types'
it('counts marked attendance once per session, excluding other people and future records', () => {
  const row: CheckIn = {id:'1', personId:'a', kind:'service', sessionId:'s', eventName:'Sunday', date:'2027-01-03', status:'late'}
  const summary = attendanceSummary([row,row,{...row,kind:'rehearsal',status:'absent'},
    {...row,personId:'b',sessionId:'b'},{...row,date:'2027-01-10',sessionId:'next'}], 'a','2027-01-04')
  expect(summary.service).toEqual({attended:1, recorded:1, last:'2027-01-03'})
  expect(summary.rehearsal.attended).toBe(0)
})
