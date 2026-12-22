import { useState } from 'react'
import CalendarAsk, { type CalendarEntry } from '../CalendarAsk'
import { t } from '../i18n'
import { uid, update, useDB } from '../store'
import type { Plan } from '../types'
import { fmtDate, fmtTime, formData } from '../ui'

const LABELS = ['Rehearsal', 'Prayer time', 'Band call time', 'Sound check', 'Run through', 'Team meeting']

/** Every time tied to a service (the service, call time, rehearsals…); tap one to put it in a calendar. */
export default function PlanTimes({ plan, canEdit }: { plan: Plan; canEdit: boolean }) {
  const db = useDB()
  const [ask, setAsk] = useState<CalendarEntry | null>(null)
  const [adding, setAdding] = useState(false)
  const church = db.churchName
  const [editing, setEditing] = useState('')
  const isRehearsal = (label: string) => /rehears|répét|repet/i.test(label)
  const rehearsal = (plan.times ?? []).find((x) => isRehearsal(x.label))
  // Rehearsal, meeting time and the service always show, side by side, even before they are set.
  const rows = [
    rehearsal
      ? { ...rehearsal, kind: 'rehearsal', set: true }
      : { id: 'rehearsal', label: t('Rehearsal'), date: '', start: '', end: '', kind: 'rehearsal', set: false },
    { id: 'call', label: t('Meeting time'), date: plan.date, start: plan.callTime ?? '', end: plan.callTime ? plan.time : '', kind: 'call', set: !!plan.callTime },
    { id: 'service', label: t('Service'), date: plan.date, start: plan.time, end: plan.endTime ?? '', kind: 'service', set: true },
    ...(plan.times ?? []).filter((x) => x !== rehearsal).map((x) => ({ ...x, kind: 'extra', set: true })),
  ]
  const mutPlan = (fn: (p: Plan) => void) => update((d) => {
    const p = d.plans.find((x) => x.id === plan.id)
    if (p) fn(p)
  })

  return (
    <div className="card plan-times-card">
      <div className="spread">
        <h2>{t('Times')}</h2>
        {canEdit && !adding && <button className="sm no-print" onClick={() => setAdding(true)}>+ {t('Add a time')}</button>}
      </div>
      <ul className="time-list">
        {rows.map((r) => (
          <li key={r.id} className={`${r.kind === 'service' ? 'main' : ''}${r.set ? '' : ' unset'}`}>
            <span className="time-day">{r.set && r.date ? fmtDate(r.date, { weekday: 'short' }) : '—'}</span>
            <span className="grow">
              <strong>{r.label}</strong>
              <small>
                {!r.set
                  ? t('Not set yet')
                  : <>
                      {fmtDate(r.date, { month: 'short', day: 'numeric' })}
                      {r.start ? ` · ${fmtTime(r.start)}` : ` · ${t('time to be confirmed')}`}
                      {r.start && r.end ? ` – ${fmtTime(r.end)}` : ''}
                    </>}
              </small>
            </span>
            {canEdit && (r.kind === 'rehearsal' || r.kind === 'call') && editing !== r.id && (
              <button className="sm no-print" onClick={() => setEditing(r.id)}>{r.set ? t('Change') : t('Set')}</button>
            )}
            {r.set && !canEdit && <button
              className="sm no-print cal-add"
              aria-label={t('Add to calendar')}
              title={t('Add to calendar')}
              onClick={() =>
                setAsk({
                  uid: `${plan.id}-${r.id}`,
                  title: r.id === 'service' ? plan.title : `${r.label} — ${plan.title}`,
                  date: r.date,
                  time: r.start,
                  end: r.end || undefined,
                  description: church,
                })
              }
            >
              + {t('Calendar')}
            </button>}
            {canEdit && editing === r.id && (
              <form
                className="time-form time-edit no-print"
                onSubmit={(e) => {
                  const f = formData(e)
                  if (r.kind === 'call') mutPlan((p) => (p.callTime = f.start))
                  else
                    mutPlan((p) => {
                      const next = { id: rehearsal?.id ?? uid(), label: rehearsal?.label ?? t('Rehearsal'), date: f.date, start: f.start, end: f.end }
                      p.times = rehearsal ? (p.times ?? []).map((x) => (x.id === rehearsal.id ? next : x)) : [next, ...(p.times ?? [])]
                    })
                  setEditing('')
                }}
              >
                {r.kind === 'rehearsal' && <input name="date" type="date" defaultValue={r.date || plan.date} max={plan.date} aria-label={t('Date')} required />}
                <input name="start" type="time" defaultValue={r.start} aria-label={t('Starts')} required autoFocus />
                {r.kind === 'rehearsal' && <input name="end" type="time" defaultValue={r.end} aria-label={t('Ends')} />}
                <button className="primary sm">{t('Save')}</button>
                {r.kind === 'call' && r.set && (
                  <button type="button" className="ghost sm danger" onClick={() => (mutPlan((p) => (p.callTime = '')), setEditing(''))}>{t('Remove')}</button>
                )}
                <button type="button" className="ghost sm" onClick={() => setEditing('')}>{t('Cancel')}</button>
              </form>
            )}
            {canEdit && r.set && (r.kind === 'extra' || r.kind === 'rehearsal') && (
              <button
                className="ghost sm danger no-print"
                aria-label={t('Remove')}
                onClick={() => update((d) => {
                  const p = d.plans.find((x) => x.id === plan.id)
                  if (p) p.times = (p.times ?? []).filter((x) => x.id !== r.id)
                })}
              >
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      {canEdit && adding && (
        <form
          className="time-form no-print"
          onSubmit={(e) => {
            const f = formData(e)
            update((d) => {
              const p = d.plans.find((x) => x.id === plan.id)
              if (p) p.times = [...(p.times ?? []), { id: uid(), label: f.label.trim(), date: f.date, start: f.start, end: f.end }]
            })
            setAdding(false)
          }}
        >
          <input name="label" list="time-labels" placeholder={t('What is it? e.g. Rehearsal')} aria-label={t('What is it?')} maxLength={60} required autoFocus />
          <datalist id="time-labels">{LABELS.map((l) => <option key={l} value={t(l)} />)}</datalist>
          <input name="date" type="date" defaultValue={plan.date} aria-label={t('Date')} required />
          <input name="start" type="time" aria-label={t('Starts')} required />
          <input name="end" type="time" aria-label={t('Ends')} />
          <button className="primary sm">{t('Add')}</button>
          <button type="button" className="ghost sm" onClick={() => setAdding(false)}>{t('Cancel')}</button>
        </form>
      )}
      {ask && <CalendarAsk entry={ask} onClose={() => setAsk(null)} />}
    </div>
  )
}
