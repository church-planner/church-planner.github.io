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
export function Readiness({plan,open,brief=false}:{plan:Plan;open:number;brief?:boolean}){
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
  // In a list the chip names the one thing to do next; the service's own card and page carry the rest.
  if(brief){
    const unpicked=songs.length-chosen.length
    const todo=conflict?t('Someone is away'):open?(open===1?t('1 role open'):t('{n} roles open',{n:open})):label===t('Needs attention')?t('Decline to replace'):
      !plan.assignments.length?t('No one scheduled'):!plan.items.length?t('No order of service'):
      unpicked?(unpicked===1?t('1 song to choose'):t('{n} songs to choose',{n:unpicked})):incomplete?t('Song leader missing'):
      !timing.duration||timing.difference?t('Check the timing'):label
    return <span className={todo===t('Ready')?'fact ok ready-chip':todo===t('Awaiting responses')?'fact ready-chip':'fact wait ready-chip'}>{todo}</span>
  }
  return <span className="muted small" style={{display:'block',whiteSpace:'normal'}}>
    <b>{label}</b>{songs.length>0&&' · '+t('{n}/{total} songs',{n:chosen.length,total:songs.length})}
    {!!pending.length&& (sent?(unsent?' · '+t('{n} requests not emailed yet',{n:unsent}):' · '+t('All requests emailed')):' · '+t('Email status unavailable'))}
  </span>
}
