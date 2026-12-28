import { useEffect, useState } from 'react'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'

interface Job {name:string; due:string; done:string|null; paused:boolean}
interface Attempt {id:string; job:string; recipient:string; started:string; state:string}
interface Panel {jobs:Job[]; history:Attempt[]}
interface Preview {recipients:string[]; subject:string; text:string}

const when = (date:string) => new Date(date).toLocaleString(locale(), {
  timeZone:'America/Phoenix', weekday:'short', month:'short', day:'numeric', hour:'numeric', minute:'2-digit',
})

export default function MailControls(){
  const [data,setData] = useState<Panel>()
  const [preview,setPreview] = useState<Preview>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState(false)
  const names: Record<string,string> = { nudge:t('Availability reminder'), access:t('Account invitations'), blockout:t('Days away'), requests:t('Request to serve'), remind:t('Reminder two days before'), rotation:t('Next month’s schedule'), weekly:t('The week ahead') }
  const states: Record<string,string> = { queued:t('Queued'),cancelled:t('Cancelled'), accepted:t('Accepted by mail server'), failed:t('Failed'), unknown:t('Delivery uncertain'), retry:t('Retry queued'), sending:t('Sending…') }
  async function load(action='list', target?:string) {
    if (action==='resume' && !confirm(t('Resume this job? Overdue messages may go out on the next run.'))) return
    if (action==='retry' && !confirm(t('Queue a retry for this recipient on the next run?'))) return
    setBusy(true)
    setPreview(undefined)
    try {
      const result=await supabase.rpc('mail_controls',{action,target:target??null})
      if(result.error || !result.data) throw Error()
      setData(result.data)
      setError(false)
    } catch { setError(true) } finally { setBusy(false) }
  }
  useEffect(()=>{void load()},[])
  async function inspect(name:string){
    setBusy(true)
    setPreview(undefined)
    try {
      const result=await supabase.functions.invoke('send-reminders',{body:{dry:name}})
      if(result.error || !result.data?.nothingSent) throw Error()
      setPreview(result.data)
      setError(false)
    } catch { setError(true) } finally { setBusy(false) }
  }
  return <details className="mail-controls">
    <summary>{t('Schedule and email history')}</summary>
    <div className="spread"><small>{t('Phoenix time · No changes to messages already in progress')}</small>
      <button className="sm" disabled={busy} onClick={()=>void load()}>{t('Refresh')}</button>
    </div>
    {error && <p className="notice bad">{t('Could not verify email status. Refresh before making changes.')}</p>}
    {data?.jobs.map(j=><div className="row wrap" key={j.name}>
      <div className="grow"><strong>{names[j.name]??j.name}</strong>
        <div className="muted small">{j.paused?t('Paused'):j.done?(j.name==='requests'||j.name==='remind'?t('Sent automatically'):t('Job claimed')):when(j.due)}</div>
      </div>
      {j.name!=='access' && j.name!=='rotation' && <button className="sm" disabled={busy} onClick={()=>void inspect(j.name)}>{t('Preview')}</button>}
      {(!j.done || j.name==='requests' || j.name==='remind') && <button className="sm" disabled={busy||error} onClick={()=>void load(j.paused?'resume':'pause',j.name)}>{j.paused?t('Approve and resume'):t('Pause')}</button>}
    </div>)}
    {preview && <section className="notice" role="status">
      <strong>{t('Preview only · {n} recipients now',{n:preview.recipients.length})}</strong>
      <p>{preview.recipients.join(', ')}</p>
      <b>{preview.subject}</b>
      <p style={{whiteSpace:'pre-wrap'}}>{preview.text}</p>
    </section>}
    <details>
      <summary>{t('Recent email attempts')}</summary>
      {!data?.history.length && <p>{t('No attempts recorded yet.')}</p>}
      {data?.history.map(a=><div className="row wrap" key={a.id}>
        <div className="grow"><strong>{names[a.job]} · {states[a.state]}</strong>
          <div className="muted small">{when(a.started)} · {a.recipient}</div>
        </div>
        {a.job!=='access' && a.job!=='nudge' && a.state==='failed' && Date.now()-Date.parse(a.started)<86400000 &&
          <button className="sm" disabled={busy||error||data.jobs.find(j=>j.name===a.job)?.paused} onClick={()=>void load('retry',a.id)}>{t('Retry')}</button>}
      </div>)}
    </details>
  </details>
}
