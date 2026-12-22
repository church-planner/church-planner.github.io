import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../cloud'
import type { Plan } from '../types'
import { t } from '../i18n'
import { serviceTiming } from '../logic/services'
import { useDB } from '../store'

export const Receipts=createContext<Set<string>|null>(null)
export function useReceipts(admin:boolean) {
  const [ids,set]=useState<Set<string>|null>(null)
  useEffect(()=>{
    if(!admin)return
    let alive=true
    const load=async()=>{
      const {data,error}=await supabase.rpc('service_receipts')
      if(alive)set(error?null:new Set<string>(data??[]))
    }
    void load()
    const timer=setInterval(load,60000)
    window.addEventListener('focus',load)
    return ()=>{alive=false; clearInterval(timer); window.removeEventListener('focus',load)}
  },[admin])
  return ids
}
export function Readiness({plan,open}:{plan:Plan;open:number}){
  const db=useDB()
  const sent=useContext(Receipts)
  const pending=plan.assignments.filter(a=>a.status==='pending')
  const unsent=pending.filter(a=>!sent?.has(a.id)).length
  const songs=plan.items.filter(i=>i.type==='song')
  const chosen=songs.filter(i=>db.songs.some(s=>s.id===i.songId))
  const conflict=plan.assignments.some(a=>a.status!=='declined' && db.people.find(p=>p.id===a.personId)?.unavailable?.includes(plan.date))
  const incomplete=chosen.length!==songs.length || chosen.some(i=>!i.leadId&&!db.songs.find(s=>s.id===i.songId)?.lead)
  const timing=serviceTiming(plan)
  const label=conflict||open||plan.assignments.some(a=>a.status==='declined'&&!plan.assignments.some(b=>b.status!=='declined'&&a.teamId===b.teamId&&a.position===b.position))?t('Needs attention'):!plan.assignments.length||!plan.items.length?t('Draft'):
    incomplete||!timing.duration||timing.difference?t('Preparation incomplete'):
    pending.length?(!sent?t('Check requests'):unsent?t('Draft'):t('Awaiting responses')):t('Ready')
  return <span className="muted small" style={{display:'block',whiteSpace:'normal'}}>
    <b>{label}</b>{songs.length>0&&' · '+t('{n}/{total} songs',{n:chosen.length,total:songs.length})}
    {!!pending.length&& (sent?' · '+t('{n} emailed · {m} without receipt',{n:pending.length-unsent,m:unsent}):' · '+t('Email status unavailable'))}
  </span>
}
