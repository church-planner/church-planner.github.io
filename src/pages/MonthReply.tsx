import { useEffect, useState } from 'react'
import { supabase } from '../cloud'
import { t } from '../i18n'
import { fmtDate, toast } from '../ui'
import { nextMonth } from '../../supabase/functions/_shared/rotation'

export function MonthReply({days, busy, person}:{days:string[]; busy:boolean; person:string}) {
  const next=nextMonth()
  const current=new Date(Date.parse(next+'-01T00:00:00Z')-86400000).toISOString().slice(0,7)
  return <>{[next,current].map(month=><Reply key={person+month} month={month} days={days} busy={busy}/>)}</>
}
function Reply({month,days,busy}:{month:string;days:string[];busy:boolean}) {
  const [status,setStatus]=useState<'loading'|'ready'|'recorded'|'error'>('loading')
  useEffect(()=>{
    let alive=true
    void supabase.rpc('my_month',{period_key:month}).then(({error,data})=>{
      if(alive)setStatus(error?'error':data?'recorded':'ready')
    })
    return ()=>{alive=false}
  },[month])
  const save=async()=>{
    setStatus('loading')
    const {error,data}=await supabase.rpc('my_month',{period_key:month,confirm_reply:true,expected_days:days})
    setStatus(error||!data?'error':'recorded')
    if(error)toast(error.message)
  }
  const label=fmtDate(month+'-01',{month:'long',year:'numeric'})
  const away=days.filter(d=>d.startsWith(month+'-')).sort()
  return <div className="row wrap">
    <div className="grow"><strong>{label}</strong>
      <div className="muted small">{away.length?t('Away on {days}',{days:away.map(d=>Number(d.slice(-2))).join(', ')}):t('No days blocked')}</div>
    </div>
    {status==='recorded'?<span className="fact ok">{t('Availability confirmed')}</span>:
      <button className="sm" style={{minHeight:44,whiteSpace:'normal'}} disabled={busy||status==='loading'} onClick={()=>void save()}>
        {status==='loading'?t('Loading…'):status==='error'?t('Retry'):away.length?t('Confirm other days'):t('Available all month')}
      </button>}
  </div>
}
