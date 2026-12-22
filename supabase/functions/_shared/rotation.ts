// The shapes this file needs, declared here so it also runs alone inside an edge function.
export interface Person { id:string; firstName:string; status:string; email?:string; instrument?:string; unavailable?:string[] }
interface Assignment { id:string; personId:string; teamId:string; position:string; status:'pending'|'confirmed'|'declined' }
interface Item { id:string; type:'song'|'item'|'header'; title:string; minutes:number; notes:string }
export interface Plan { id:string; date:string; time:string; endTime?:string; callTime?:string; title:string; series:string; items:Item[]; assignments:Assignment[]; micTeam?:string }
export interface Input { people:Person[]; teams:{id:string;name:string}[]; groups:{name:string;memberIds:string[]}[]; plans:Plan[] }
export const order: [string,number][] = [
  ['Welcome and opening prayer',5], ['Worship',0],
  ['Worship song 1',5], ['Worship song 2',4], ['Worship song 3',3],
  ['Prayer',15], ['Worship song 4',3], ['Scripture reading',5],
  ['Message',50], ['Altar call and response',15], ['Announcements',10], ['Closing prayer',5],
]

export function nextMonth(now = new Date()) {
  const local = new Date(now.getTime() - 7*3600000) // Phoenix stays on MST
  return new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,1)).toISOString().slice(0,7)
}

export function rosterGroups(db: Input) {
  const members = db.people.filter(p=>p.status==='member')
  function group(name:string) {
    const ids = new Set(db.groups.filter(g=>g.name.trim().toLowerCase()===name).flatMap(g=>g.memberIds))
    return members.filter(p=>ids.has(p.id)).sort((a,b)=>a.firstName.trim().localeCompare(b.firstName.trim()) || a.id.localeCompare(b.id))
  }
  return {singers:group('singers'),band:group('band'),avl:group('avl')}
}

// Stable directory IDs prevent a namesake inheriting leadership or fallback privileges.
const dan='7621400e11b32b86edb3468884a72b6a', roland='215910dc0292ec96609cf2895c053edd'
const henock='b92149985dcb4ac791cafa03f3003630', deo='e871fecf5cfd74411cebf4baf375ffa5'
const claudia='5fc101bde533656e9be86e47ec6a95e8', princia='d7ed2cae3391d5a1ac122bff298bd475'
const grady='67f3d1766ac47d515ad702d7fe50e86f', imani='ed879ab0e7bedbb498d897bed0fa6231', hope='mxxocsw0bjv42ssh'
const core = new Set([claudia,princia,dan,grady,imani,hope])
const pairs = [[claudia,princia],[dan,grady]]

// Enumerate only the six core singers. Others fill the remaining microphones by workload.
function selectSingers(pool:Person[], locked:string[], history:Plan[], vocals:string, week:number, previous?:Plan) {
  const slots=Math.max(0,6-locked.length)
  const regulars=pool.filter(p=>core.has(p.id))
  const others=pool.filter(p=>!core.has(p.id))
  const served=(plan:Plan,id:string)=>plan.assignments.some(a=>a.teamId===vocals && a.personId===id && a.status!=='declined')
  const protectedRest=(id:string)=>week===1 && previous && !served(previous,id)
  // Nobody is rested automatically: every available core singer is scheduled. People rest by
  // marking a day away or declining, and the other singers take the microphones that leaves free.
  const target=Math.min(slots,regulars.length)
  let best:Person[]=[], cost=Infinity
  for(let mask=0;mask<2**regulars.length;mask++){
    const picked=regulars.filter((_,i)=>mask & (1<<i))
    if(picked.length!==target) continue
    const on=new Set([...locked,...picked.map(p=>p.id)])
    // If one partner cannot serve, keep the available one on the team.
    const pairMisses=pairs.filter(pair=>!pair.some(id=>on.has(id)) && regulars.some(p=>pair.includes(p.id))).length
    const rested=regulars.filter(p=>!on.has(p.id))
    const repeated=rested.filter(p=>history.length && !served(history[history.length-1],p.id)).length
    const boundary=rested.filter(p=>protectedRest(p.id)).length
    const score=pairMisses*10000+boundary*1000+repeated*100+picked.reduce((n,p)=>n+regulars.indexOf(p),0)
    if(score<cost){cost=score;best=picked}
  }
  return [...best,...others.slice(0,slots-best.length)]
}

export function rotate(db:Input, month:string, responses:string[], simulate=false) {
  if(!/^\d{4}-(0[1-9]|1[012])$/.test(month)) throw Error('Invalid month')
  const {singers,band,avl}=rosterGroups(db)
  const team=(name:string)=>db.teams.find(t=>t.name.trim().toLowerCase()===name)?.id
  const vocals=team('singers') || team('vocals'), music=team('band'), sound=team('avl')
  if(!vocals || !music || !sound) throw Error('Check Vocals, Band and AVL teams')
  const history = db.plans.filter(p=>p.date<month && p.title.trim().toLowerCase()==='sunday service')
    .sort((a,b)=>a.date.localeCompare(b.date)).slice(-8)
  const lastSunday=new Date(month+'-01T00:00Z')
  lastSunday.setUTCDate(1-(lastSunday.getUTCDay() || 7))
  const previous=history.find(h=>h.date===lastSunday.toISOString().slice(0,10))
  const result: {plan:Plan,open:string[],rest:Person[],missing:Person[],existing:boolean}[]=[]
  for(let day=1;day<=31;day++){
    const date=month+'-'+String(day).padStart(2,'0')
    const dt=new Date(date+'T00:00Z')
    if(dt.getUTCDay()!==0 || dt.toISOString().slice(0,7)!==month) continue
    const onDate=db.plans.filter(p=>p.date===date)
    const matches=onDate.filter(p=>p.title.trim().toLowerCase()==='sunday service')
    if(matches.length>1 || (!matches.length && onDate.length)) throw Error('Review service titles on '+date)
    const old=matches[0]
    const plan:Plan=old ? {...old,micTeam:vocals,assignments:[...old.assignments]} : {
      id:crypto.randomUUID(),micTeam:vocals,date,title:'Sunday Service',time:'09:00',endTime:'11:00',callTime:'08:25',series:'',
      assignments:[],items:order.map(([title,minutes])=>({id:crypto.randomUUID(),title,minutes,
        type:!minutes?'header':title.startsWith('Worship song')?'song':'item',notes:title.startsWith('Worship song')?'Dan or Roland to select song and lead.':''}))
    }
    const occupied=plan.assignments.filter(a=>a.status!=='declined')
    const used=new Set(occupied.map(a=>a.personId))
    const canOverlap=(id:string,teamId:string)=>{
      const roles=occupied.filter(a=>a.personId===id)
      return band.some(p=>p.id===id) && roles.length===1 &&
        ((roles[0].teamId===music && teamId===sound) || (roles[0].teamId===sound && teamId===music))
    }
    for(const id of used){
      const roles=occupied.filter(a=>a.personId===id)
      if(roles.length>1 && !(roles.length===2 && band.some(p=>p.id===id) &&
        roles.some(a=>a.teamId===music) && roles.some(a=>a.teamId===sound))) throw Error('Double booking on '+date)
    }
    const replied=(p:Person)=>simulate || responses.includes(p.id) || [dan,roland].includes(p.id)
    const available=(p:Person)=>replied(p) && !p.unavailable?.includes(date) && !plan.assignments.some(a=>a.personId===p.id && a.status==='declined')
    const free=(p:Person)=>available(p) && !used.has(p.id)
    const eligible=(p:Person,teamId:string)=>available(p) && (!used.has(p.id) || canOverlap(p.id,teamId))
    const ranked=(pool:Person[],teamId:string)=>{
      const score=(p:Person)=>history.reduce((n,h,i)=>n+(h.assignments.some(a=>a.teamId===teamId && a.personId===p.id && a.status!=='declined')?10000+2**i:0),0)
      return pool.filter(p=>eligible(p,teamId)).sort((a,b)=>score(a)-score(b))
    }
    const open:string[]=[]
    function assign(teamId:string,position:string,p?:Person){
      if(occupied.some(a=>a.teamId===teamId && a.position===position)) return
      if(!p || !eligible(p,teamId)){open.push(position);return}
      plan.assignments.push({id:crypto.randomUUID(),personId:p.id,teamId,position,status:'pending'})
      occupied.push(plan.assignments[plan.assignments.length-1])
      used.add(p.id)
    }
    const backup=ranked(band.filter(p=>[roland,henock].includes(p.id)),sound)
    assign(sound,'Sound',ranked(avl,sound)[0] ?? backup[0] ?? band.find(p=>p.id===deo && eligible(p,sound)))
    for(const [role,id] of [['Piano',roland],['Bass',henock],['Drums',deo]]){
      const qualified=band.filter(p=>p.instrument?.toLowerCase().split(',').map(x=>x.trim()).includes(role.toLowerCase()) && eligible(p,music))
      const sub=qualified.find(p=>![roland,henock,deo].includes(p.id))
      assign(music,role,qualified.find(p=>p.id===id) ?? sub)
    }
    const locked=occupied.filter(a=>a.teamId===vocals).map(a=>a.personId)
    const selected=selectSingers(ranked(singers,vocals),locked,history,vocals,result.length,previous)
    let extras=occupied.filter(a=>a.teamId===vocals && !/^Mic [1-6]$/.test(a.position)).length
    for(let i=1;i<=6;i++){
      if(occupied.some(a=>a.teamId===vocals && a.position==='Mic '+i)) continue
      if(extras>0){extras--;continue}
      assign(vocals,'Mic '+i,selected.shift())
    }
    result.push({plan,open,existing:!!old,rest:singers.filter(free),missing:[...singers,...band,...avl].filter(p=>!replied(p))})
    history.push(plan)
  }
  return result
}
