import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// Run the real handler with no network transports or credentials.
const source = stripTypeScriptTypes(readFileSync('supabase/functions/send-reminders/index.ts','utf8').replace(/^import .*$/gm,''))
async function exercise({invalid=false,preview=false,paused=false,broken=false,refused=false}={}) {
  const delivered:string[] = [], actions:string[] = [], outcomes:string[]=[]
  const due='2026-12-26T18:00:00Z'
  const jobs=['requests','weekly','blockout'].map(name=>({name,due,paused,done:name==='blockout'?due:null,params:{month:'2027-01'}}))
  const rows = {
    people:[{id:'a',firstName:'Taylor',status:'member',email:'taylor@example.dev'},{id:'b',firstName:'Sam',status:'member',email:'sam@example.dev',unavailable:['2026-12-27']}],
    teams:[{id:'band',name:'Band'}],
    plans:[{id:'s',title:'Sunday Service',date:'2026-12-27',time:'09:00',callTime:'08:25',assignments:['a','b'].map(id=>({id,personId:id,status:'pending',teamId:'band',position:'Bass'}))}],
  }
  const admin={
    auth:{getUser:async()=>({data:{user:{id:'test',email:'taylor@example.dev'}}})},
    from(table:string){
      let collection=''
      return {
        select(){return this},eq(field:string,value:string){if(field==='collection')collection=value;return this},
        gt(){return this}, update({state}){outcomes.push(state);return this},
        maybeSingle(){return {data:table==='app_secrets'?{value:'local'}:table==='members'?{role:'admin'}:{data:{timezone:'America/Phoenix'}}}},
        then(resolve){resolve({data:table==='mail_jobs'?jobs:(rows[collection]??[]).map(data=>({data})),error:broken&&collection==='people'?{}:null})},
        upsert(){return {error:null}}
      }
    },
    rpc(name,args){
      actions.push(name)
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
  const start=new Function('Deno','nodemailer','createClient','rotate','Date','fetch',source)
  start({env:{get:()=> 'local'},serve:fn=>run=fn},fakeMail,()=>admin,()=>{
    if(invalid)throw Error('Incomplete roster')
    return []
  },Clock,()=>{throw Error('Network prohibited')})
  const response=await run(new Request('https://local.invalid',{method:'POST',headers:preview?{authorization:'Bearer local'}:{'x-cron-secret':'local'},body:JSON.stringify(preview?{dry:'requests'}:{})}))
  return {delivered, actions, outcomes, status:response.status, body:await response.json()}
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
it('keeps requests closed on rotation failure and incomplete reads',async()=>{
  for(const options of [{invalid:true},{broken:true}]){
    const result=await exercise(options)
    expect(result.status).toBe(503)
    expect(result.delivered).toEqual([])
  }
})
it('does not send when paused',async()=>expect((await exercise({paused:true})).delivered).toEqual([]))
it('records confirmed SMTP failures without marking them as sent',async()=>{
  expect((await exercise({refused:true})).outcomes).toEqual(['failed','failed'])
})
