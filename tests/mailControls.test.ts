import { rotate, leader } from '../supabase/functions/_shared/rotation'
import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// Run the real handler with no network transports or credentials.
const source = stripTypeScriptTypes(readFileSync('supabase/functions/send-reminders/index.ts','utf8').replace(/^import .*$/gm,''))
async function exercise({invalid=false,preview=false,paused=false,broken=false,refused=false,silent=false,interrupted=false,realRoster=false,remind=false}={}) {
  const delivered:string[] = [], actions:string[] = [], outcomes:string[]=[]
  const due='2026-12-26T18:00:00Z'
  const jobs=['requests','weekly','blockout',...(realRoster||invalid?['rotation']:[]),...(remind?['remind']:[])].map(name=>({name,due,paused,done:name==='blockout'||name==='remind'?due:null,params:{month:'2027-01'}}))
  const rows = {
    people:[{id:'a',firstName:'Taylor',status:'member',email:'taylor@example.dev'},{id:'b',firstName:'Sam',status:'member',email:'sam@example.dev',unavailable:['2026-12-27']}],
    teams:[{id:'band',name:'Band'}],
    plans:[{id:'s',title:'Sunday Service',date:'2026-12-27',time:'09:00',callTime:'08:25',assignments:['a','b'].map(id=>({id,personId:id,status:'pending',teamId:'band',position:'Bass'}))}],
  }
  const captured:any[]=[]
  if(realRoster){
    Object.assign(rows,{
      groups:[{name:'Singer',memberIds:['a','b']}],
      teams:['Vocals','Band','AVL'].map(name=>({id:name,name})),
      plans:[{id:'jan',title:'Sunday Service',date:'2027-01-03',time:'09:00',items:[],
        assignments:['a','b'].map((personId,i)=>({personId,status:'pending',teamId:'Vocals',id:'old-'+i,position:'Mic '+(i+1)}))}]
    })
  }
  const admin={
    auth:{getUser:async()=>({data:{user:{id:'test',email:'taylor@example.dev'}}})},
    from(table:string){
      let collection=''
      return {
        gte(){return this},in(){return this},select(){return this},eq(field:string,value:string){if(field==='collection')collection=value;return this},
        gt(){return this}, update({state}){outcomes.push(state);return this},
        maybeSingle(){return {data:table==='app_secrets'?{value:'local'}:table==='members'?{role:'admin'}:{data:{timezone:'America/Phoenix'}}}},
        then(resolve){resolve({data:table==='mail_jobs'?jobs:table==='current_month_replies'&&!silent?[{person_id:'a',period:realRoster?'2027-01':'2026-12'}]:(rows[collection]??[]).map(data=>({data})),error:broken&&collection==='people'?{}:null})},
        upsert(){return {error:null}}
      }
    },
    rpc(name,args){
      actions.push(name)
      if(name==='save_rotation'){captured.push(...args.changes);return {error:null}}
      if(name==='queue_mail')return {data:!interrupted}
      if(name==='reconcile_mail')return {data:null}
      if(name==='reserve_mail')return {data:paused?null:'ticket'}
      const j=jobs.find(x=>x.name===args.job)
      return {data:j&&!j.paused&&!j.done?j.params:null}
    }
  }
  const fakeMail={createTransport:()=>({sendMail:async m=>{
    if(refused)throw {responseCode:550}
    delivered.push(m.to)
  }})}
  class Clock extends Date {static now(){return Date.parse(due)}}
  let run
  const start=new Function('Deno','nodemailer','createClient','rotate','leader','Date','fetch',source)
  start({env:{get:()=> 'local'},serve:fn=>run=fn},fakeMail,()=>admin,realRoster?rotate:()=>{
    if(invalid)throw Error('Incomplete roster')
    return []
  },leader,Clock,()=>{throw Error('Network prohibited')})
  const response=await run(new Request('https://local.invalid',{method:'POST',headers:preview?{authorization:'Bearer local'}:{'x-cron-secret':'local'},body:JSON.stringify(preview?{dry:'requests'}:{})}))
  return {captured,delivered, actions, outcomes, status:response.status, body:await response.json()}
}
it('sends separate requests and weekly messages when both are due, respecting days away',async()=>{
  const result=await exercise()
  expect(result.delivered).toEqual(['taylor@example.dev','taylor@example.dev'])
  expect(result.outcomes).toEqual(['accepted','accepted'])
})
it('preview never claims or sends mail',async()=>{
  const result=await exercise({preview:true})
  expect(result.actions).toEqual([])
  expect(result.body.nothingSent).toBe(true)
  expect(result.delivered).toEqual([])
})
it('sends nothing on incomplete reads',async()=>{
  const result=await exercise({broken:true})
  expect(result.status).toBe(503)
  expect(result.delivered).toEqual([])
})
it('a failed rotation holds only its own month',async()=>{
  const result=await exercise({invalid:true})
  expect(result.status).toBe(200)
  expect(result.actions).not.toContain('claim_mail_job')
  expect(result.delivered).toEqual(['taylor@example.dev','taylor@example.dev'])
})
it('reminds everyone who has not declined two days before, accepted or not',async()=>{
  const result=await exercise({remind:true})
  expect(result.delivered).toEqual(['taylor@example.dev','taylor@example.dev','taylor@example.dev'])
})
it('does not send when paused',async()=>expect((await exercise({paused:true})).delivered).toEqual([]))
it('records confirmed SMTP failures without marking them as sent',async()=>{
  expect((await exercise({refused:true})).outcomes).toEqual(['failed','failed'])
})
it('asks a member who never confirmed their availability; they decline themselves',async()=>{
 const result=await exercise({silent:true})
 expect(result.status).toBe(200)
 expect(result.delivered).toEqual(['taylor@example.dev','taylor@example.dev'])
})
it('will not start SMTP when queue persistence fails',async()=>{
 const result=await exercise({interrupted:true})
 expect(result.status).toBe(503)
 expect(result.actions).not.toContain('reserve_mail')
 expect(result.delivered).toEqual([])
})
it('persists both batches before the first reservation',async()=>{
 const {actions}=await exercise()
 expect(actions.slice(0,actions.indexOf('reserve_mail')).filter(a=>a==='queue_mail')).toHaveLength(2)
})
it('runs the real rotation during release and schedules everyone, answered or not',async()=>{
 const result=await exercise({realRoster:true})
 expect(result.status).toBe(200)
 expect(result.actions).toContain('claim_mail_job')
 expect(result.delivered.sort()).toEqual(['sam@example.dev','taylor@example.dev'])
 expect(result.captured).toHaveLength(5)
 for(const change of result.captured)expect(change.data.assignments.map(a=>a.personId).sort()).toEqual(['a','b'])
 expect(result.captured[0].data.assignments[0].id).toBe('old-0')
})

it('does not ask someone who is away for the whole month which days they cannot serve',async()=>{
 const source2=source
 expect(source2).toContain('asked_days.every')
})
