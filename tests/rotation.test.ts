import {it,expect} from 'vitest'
import {rotate,nextMonth} from '../supabase/functions/_shared/rotation'
const ids=['7621400e11b32b86edb3468884a72b6a','215910dc0292ec96609cf2895c053edd','b92149985dcb4ac791cafa03f3003630','e871fecf5cfd74411cebf4baf375ffa5','5fc101bde533656e9be86e47ec6a95e8','d7ed2cae3391d5a1ac122bff298bd475','67f3d1766ac47d515ad702d7fe50e86f','ed879ab0e7bedbb498d897bed0fa6231','mxxocsw0bjv42ssh']
const names=['Dan','Roland','Henock','Deo','Claudia','Princia','Grady','Imani','Hope','Naomi','Regis','Yedidiah','Sound']
function fixture(){
 const people=names.map((firstName,i)=>({id:ids[i]||firstName,firstName,status:'member',instrument:['','Piano','Bass','Drums'][i]}))
 return {people,teams:['Vocals','Band','AVL'].map(name=>({id:name,name})),plans:[],groups:[
  {name:'Singers',memberIds:[ids[0],...ids.slice(4),...names.slice(9,12)]},{name:'Band',memberIds:ids.slice(1,4)}
 ]} as any
}
const jan='2027-01'
const core=[ids[0],...ids.slice(4)]
it('schedules all six every Sunday, protects both pairs and allows only instrument plus AVL overlap',()=>{
 const rows=rotate(fixture(),jan,[],true)
 expect(rows.map(x=>x.plan.date.slice(-2))).toEqual(['03','10','17','24','31'])
 const rests=rows.map(x=>x.rest.filter(p=>core.includes(p.id)).map(p=>p.id))
 expect(rests.map(r=>r.length)).toEqual([0,0,0,0,0])
 for(const [index,{plan,rest,open}] of rows.entries()){
  expect(plan.items.reduce((n,i)=>n+i.minutes,0)).toBe(120)
  expect(rest).toHaveLength(3)
  expect(open).toEqual([])
  expect(plan.assignments).toHaveLength(10)
  expect(plan.assignments.filter(a=>a.teamId==='Band').map(a=>a.personId)).toEqual(ids.slice(1,4))
  expect(new Set(plan.assignments.map(a=>a.personId)).size).toBe(9)
  expect(rests[index]).not.toEqual(expect.arrayContaining([ids[4],ids[5]]))
  expect(rests[index]).not.toEqual(expect.arrayContaining([ids[0],ids[6]]))
  expect(rests[index].some(id=>rests[index-1]?.includes(id))).toBe(false)
 }
 const db=fixture()
 db.plans=rows.map(x=>x.plan)
 expect(rotate(db,jan,[],true).map(x=>x.plan)).toEqual(db.plans)
 const feb=rotate(db,'2027-02',[],true)
 expect(feb[1].rest.some(p=>rests[4].includes(p.id))).toBe(false)
})
it('covers a blocked partner and fills shortages without forcing unavailable people',()=>{
 const db=fixture()
 db.people[4].unavailable=['2027-01-10']
 db.people[0].unavailable=['2027-01-10']
 const on=rotate(db,jan,[],true)[1].plan.assignments.map(a=>a.personId)
 expect(on).toEqual(expect.arrayContaining([ids[5],ids[6],ids[7],ids[8]]))
 expect(on).not.toContain(ids[0])
 expect(on).not.toContain(ids[4])
})
it('requires replies except for leaders, respects blockouts and uses Deo last',()=>{
 const db=fixture()
 expect(rotate(db,jan,[])[0].plan.assignments.map(a=>a.personId).sort()).toEqual([ids[0],ids[1],ids[1]].sort())
 db.people[1].unavailable=['2027-01-03']
 const first=rotate(db,jan,[ids[3]])[0].plan
 expect(first.assignments.find(a=>a.position==='Sound')?.personId).toBe(ids[3])
 expect(first.assignments.some(a=>a.personId===ids[1])).toBe(false)
})
it('prefers dedicated AVL and keeps existing services',()=>{
 const db=fixture()
 db.groups.push({name:'AVL',memberIds:['Sound']})
 const first=rotate(db,jan,[],true)[0]
 expect(first.open).toEqual([])
 first.plan.items=[]
 db.plans=[first.plan]
 expect(rotate(db,jan,[],true)[0].plan).toEqual(first.plan)
 expect(nextMonth(new Date('2027-01-01T06:59Z'))).toBe(jan)
})
