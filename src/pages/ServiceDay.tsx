import { useState } from 'react'
import type { Plan } from '../types'
import { useDB } from '../store'
import { Modal, downloadFile, fmtTime } from '../ui'
import { t } from '../i18n'
import { offlineSheet } from '../logic/offlineSheet'

export default function ServiceDay({plan, clocks, me}:{plan:Plan; clocks:string[]; me?:string}) {
  const db=useDB()
  const [index,setIndex]=useState<number|null>(null)
  const rows=plan.items.flatMap((item,i)=>{
    if(item.type==='header') return []
    const song=db.songs.find(s=>s.id===item.songId)
    const lead=db.people.find(p=>p.id===item.leadId)?.firstName || song?.lead
    const detail=[clocks[i],item.minutes+' min',song?.artist,song?.key,song?.bpm && song.bpm+' BPM'].filter(Boolean).join(' · ')
    return [{title:song?.title||item.title,detail,lyrics:song?.lyrics||'',lead,link:song?.link,id:item.id}]
  })
  if(!rows.length)return null
  const n=Math.min(index??0,rows.length-1)
  const row=rows[n]
  const role=plan.assignments.filter(a=>a.personId===me&&a.status!=='declined').map(a=>a.position+' ('+(a.status==='confirmed'?t('Accepted'):t('Pending'))+')').join(', ')
  const heading=[plan.date,plan.title,plan.callTime&&t('Meeting time {time}',{time:fmtTime(plan.callTime)}),role].filter(Boolean).join(' · ')
  return <>
    <button className="no-print" onClick={()=>setIndex(0)}>{t('Service day')}</button>
    {index!==null&&<Modal title={t('Service day')} onClose={()=>setIndex(null)}>
      <div className="stack">
        <small>{heading}</small>
        <div className="spread" style={{flexWrap:'wrap',gap:8}}>
          <button style={{minHeight:44}} disabled={!n} onClick={()=>setIndex(n-1)}>{t('Previous')}</button>
          <span>{n+1} / {rows.length}</span>
          <button style={{minHeight:44}} className="primary" disabled={n===rows.length-1} onClick={()=>setIndex(n+1)}>{t('Next')}</button>
        </div>
        <div aria-live="polite">
          <div className="eyebrow">{row.detail}</div><h2>{row.title}</h2>
          {row.lead&&<p>{t('Led by {name}',{name:row.lead})}</p>}
          {row.link&&/^https?:\/\//i.test(row.link)&&<a href={row.link} target="_blank" rel="noopener noreferrer">{t('Listen')}</a>}
          {rows.slice(n+1,n+3).map(r=><p key={r.id} className="muted">{t('Up next')} · {r.title}</p>)}
        </div>
        {row.lyrics&&<div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:'1.25rem',lineHeight:1.65}}>{row.lyrics}</div>}
        <small>{t('A saved copy stays on this device after sign-out. Download again after changes.')}</small>
        <button onClick={()=>downloadFile('service-'+plan.date+'.html',offlineSheet(heading,rows,new Date().toISOString()),'text/html;charset=utf-8')}>{t('Save offline copy')}</button>
      </div>
    </Modal>}
  </>
}
