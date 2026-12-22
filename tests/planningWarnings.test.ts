import { expect, it } from 'vitest'
import { addServiceRoles, openSpots, roster } from '../src/logic/roster'
import { serviceTiming } from '../src/logic/services'
import type { Assignment, Team } from '../src/types'

const service: Team = { id: 'service', name: 'Service', positions: ['Prayer', 'Preacher', 'Announcements', 'Scripture Reading', 'Closing', 'Offering', 'Altar call', 'Song lead'] }
const teams = [service, { id: 'band', name: 'Band', positions: ['Piano','Bass','Drums'] },
  { id: 'avl', name: 'AVL', positions: ['Sound'] }, { id: 'vocals', name: 'Vocals', positions: ['Lead'] }]
const assignments: Assignment[] = teams.slice(1).flatMap(team =>
  (team.id === 'vocals' ? Array.from({length:6}, (_,i) => 'Mic ' + (i+1)) : team.positions)
    .map(position => ({ id: position, position, teamId: team.id, personId: position, status: 'pending' as const })))

it('does not count eight unrequested service duties against ten covered positions', () => {
  expect(openSpots(roster({assignments},teams))).toBe(0)
  expect(openSpots(roster({assignments: assignments.slice(1)},teams))).toBe(1)
  expect(openSpots(roster({assignments: assignments.slice(0,-1)},teams))).toBe(1)
})
it('shows a declined extra duty until replaced', () => {
  const duty: Assignment = {id:'1',personId:'a',teamId:'service',position:'Prayer',status:'declined'}
  expect(openSpots(roster({assignments:[...assignments,duty]}, teams))).toBe(1)
  expect(openSpots(roster({assignments:[...assignments,duty,{...duty,id:'2',personId:'b',status:'pending'}]},teams))).toBe(0)
})
it('respects explicit team preferences when new duties appear', () => {
  const team = {...service,positions:['Prayer'],optional:[] as string[]}
  addServiceRoles(team,['Prayer','Song lead'])
  expect(team.optional).toEqual(['Song lead'])
  expect(openSpots(roster({assignments:[]},[team]))).toBe(1)
})
function timing(minutes:number, time='09:00', endTime='11:00') {
  const item = {id:'a',type:'item' as const,title:'Prayer',notes:'',minutes}
  return serviceTiming({time,endTime,items:[item,{...item,id:'h',type:'header',minutes:5}]})
}
it('ignores headings and measures unplanned and excess minutes', () => {
  expect(timing(49)).toEqual({planned:49,duration:120,difference:-71})
  expect(timing(135).difference).toBe(15)
  expect(timing(120).difference).toBe(0)
  expect(timing(0).difference).toBe(-120)
})
it('handles crossover services and avoids guessing missing or equal times', () => {
  expect(timing(120,'22:00','00:30').difference).toBe(-30)
  expect(timing(60,'09:00','').difference).toBeNull()
  expect(timing(60,'','11:00').difference).toBeNull()
  expect(timing(60,'09:00','09:00').difference).toBeNull()
})

it('uses plan-specific role settings and preserves the default for the next service', () => {
  const plan = {assignments,requiredRoles:{service:['Prayer']}}
  expect(openSpots(roster(plan,teams))).toBe(1)
  expect(openSpots(roster({assignments},teams))).toBe(0)
  expect(openSpots(roster({assignments:[],requiredRoles:{band:[],avl:[],vocals:[]}},teams))).toBe(0)
})
