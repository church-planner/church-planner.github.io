import {it,expect} from 'vitest'
import {rotate,type Input} from '../supabase/functions/_shared/rotation'
import {offlineSheet} from '../src/logic/offlineSheet'

const dan='7621400e11b32b86edb3468884a72b6a', roland='215910dc0292ec96609cf2895c053edd'
const deo='e871fecf5cfd74411cebf4baf375ffa5',henock='b92149985dcb4ac791cafa03f3003630'
const singers=['Imani','Claudia',dan,'Grady','Hope','Princia']
const all=[...singers,roland,henock,deo,'Yan','Regis']
function fixture():Input{
 const db:Input={people:all.map(id=>({id,firstName:({[dan]:'Dan',[roland]:'Roland',[deo]:'Deo',[henock]:'Henock'})[id]||id,
 status:'member',instrument:({[roland]:'Piano',[deo]:'Drums',[henock]:'Bass'})[id]})),
 teams:['Vocals','Band','AVL'].map(name=>({id:name,name})),
 groups:[{name:'Singer',memberIds:singers},{name:'Band',memberIds:[roland,henock,deo]},{name:'AVL',memberIds:['Yan','Regis']}],plans:[]}
 db.plans=rotate(db,'2027-01',all).map(({plan},i)=>{
   for(const a of plan.assignments){
     if(a.teamId==='Vocals')a.personId=singers[Number(a.position.at(-1))-1]
     if(a.teamId==='AVL')a.personId=i%2?'Regis':'Yan'
   }
   return plan
 })
 return db
}
it('keeps the saved January lineup and carries microphones into February',()=>{
 const db=fixture()
 const jan=rotate(db,'2027-01',all)
 expect(jan.map(x=>x.plan)).toEqual(db.plans)
 expect(jan.map(x=>x.plan.assignments.find(a=>a.teamId==='AVL')?.personId)).toEqual(['Yan','Regis','Yan','Regis','Yan'])
 const feb=rotate(db,'2027-02',all)
 for(const row of [...jan,...feb]){
  expect(row.open).toEqual([])
  expect(row.rest).toEqual([])
  expect(row.plan.assignments.filter(a=>a.teamId==='Vocals').map(a=>a.personId)).toEqual(singers)
 }
 expect(feb[0].plan.assignments.find(a=>a.teamId==='AVL')?.personId).toBe('Regis')
})
it('drops unasked pending roles for silence, preserves a direct acceptance and keeps silence separate from rest',()=>{
 const db=fixture()
 db.plans[0].assignments.find(a=>a.personId===deo)!.status='confirmed'
 const rows=rotate(db,'2027-01',[])
 expect(rows[0].plan.assignments.map(a=>a.personId)).toContain(deo)
 expect(rows[1].plan.assignments.map(a=>a.personId).sort()).toEqual([dan,roland,roland].sort())
 expect(rows[1].rest).toHaveLength(0)
 expect(rows[1].missing.map(p=>p.id)).toContain('Hope')
})
it('a voluntary absence leaves only that microphone open, including on existing plans',()=>{
 const db=fixture()
 db.people.find(p=>p.id==='Hope')!.unavailable=['2027-01-10']
 db.plans[2].assignments.find(a=>a.personId==='Claudia')!.status='declined'
 const rows=rotate(db,'2027-01',all)
 expect(rows.map(x=>x.open)).toEqual([[],['Mic 5'],['Mic 2'],[],[]])
 expect(rows[1].rest.map(p=>p.id)).toEqual(['Hope'])
 expect(rows[2].rest.map(p=>p.id)).toEqual(['Claudia'])
})
it('never silently benches a seventh singer',()=>{
 const db=fixture()
 db.groups[0].memberIds=[...singers,'extra']
 db.people.push({id:'extra',firstName:'Extra',status:'member'})
 expect(()=>rotate(db,'2027-01',[...all,'extra'])).toThrow(/microphones/)
})
it('exports only the read-only allowlist and escapes pasted lyrics',()=>{
 const entry={title:'Test',lyrics:'<script>alert(1)</script>',detail:'9 AM',notes:'private',link:'https://example.org',lead:'private'}
 const html=offlineSheet('Plan',[entry],'now')
 expect(html).not.toMatch(/<script>|private|example.org/)
 expect(html).toContain('&lt;script&gt;')
})
it('gives a standing service role to its person on every new Sunday, and never twice',()=>{
 const db=fixture()
 db.people.push({id:'bishop',firstName:'Bishop',status:'visitor',unavailable:['2027-02-14']})
 db.teams.push({id:'svc',name:'Service',always:{Offering:'bishop'}})
 const feb=rotate(db,'2027-02',all)
 const offering=feb.map(x=>x.plan.assignments.filter(a=>a.teamId==='svc'&&a.position==='Offering').map(a=>a.personId))
 expect(offering).toEqual([['bishop'],[],['bishop'],['bishop']])
 db.plans.push(...feb.map(x=>x.plan))
 const again=rotate(db,'2027-02',all)
 expect(again.map(x=>x.plan.assignments.filter(a=>a.position==='Offering').length)).toEqual([1,0,1,1])
})
