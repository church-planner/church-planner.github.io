import { useState } from 'react'
import { t,locale } from '../i18n'
import { supabase } from '../cloud'
import { useDB } from '../store'
import { fullName } from '../ui'

type Change={at_time:string; editor:string; person_id:string; prior:number|null; amount:number|null}
export function CorrectionHistory({month,fmt}:{month:string;fmt:(value:number)=>string}){
  const [rows,setRows]=useState<Change[]|null>()
  const db=useDB()
  async function load(){
    setRows(undefined)
    const {data,error}=await supabase.rpc('cotisation_history',{period_key:month})
    setRows(error?null:data)
  }
  return <details className="card" onToggle={e=>{if(e.currentTarget.open)void load()}}>
    <summary>{t('Recent corrections')}</summary>
    {rows===undefined?t('Loading…'):rows===null?t('History unavailable'):!rows.length?t('No recorded changes'):rows.map((r,i)=>{
      const p=db.people.find(x=>x.id===r.person_id)
      return <p key={i}><b>{p?fullName(p):t('Other entries')}</b> · {r.prior===null?'—':fmt(r.prior)} → {r.amount===null?'—':fmt(r.amount)}
        <br/><small>{new Date(r.at_time).toLocaleString(locale())} · {r.editor||'—'}</small></p>
    })}
  </details>
}
