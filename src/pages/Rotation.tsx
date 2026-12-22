import { useState } from 'react'
import { useDB } from '../store'
import { nextMonth, rotate } from '../../supabase/functions/_shared/rotation'

export function RotationPreview(){
  const db=useDB()
  const [show,setShow]=useState(false)
  const month=nextMonth()
  function preview(){
    try {
      return rotate(db,month,[],true).map(({plan,rest,open})=>
        <details key={plan.date}>
          <summary>{plan.date} · {open.length} open</summary>
          <p>Call {plan.callTime} · {plan.time} – {plan.endTime}</p>
          {plan.assignments.filter(a=>a.status!=='declined').map(a=>
            <div key={a.id}>{a.position} · {db.people.find(p=>p.id===a.personId)?.firstName}</div>)}
          <p>Days away or declined · {rest.map(p=>p.firstName).join(', ') || '—'}</p>
          <p>Open · {open.join(', ') || '—'}</p>
          <strong>Order of service</strong>
          {plan.items.map(i=><div key={i.id}>{i.title} {i.minutes>0 && '· '+i.minutes+' min'}</div>)}
        </details>)
    } catch (err) {return <p>{String(err)}</p>}
  }
  return <details className="card" onToggle={e=>setShow(e.currentTarget.open)}>
    <summary>Sunday rotation preview · {month}</summary>
    <p className="muted small">Example assuming everyone responds. Saved blockouts apply. Nothing is published or emailed.</p>
    {show && preview()}
  </details>
}
