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
  const rows = [
    { id: 'service', label: t('Service'), date: plan.date, start: plan.time, end: plan.endTime ?? '', own: true },
    ...(plan.callTime ? [{ id: 'call', label: t('Call time'), date: plan.date, start: plan.callTime, end: plan.time, own: true }] : []),
    ...(plan.times ?? []).map((x) => ({ ...x, own: false })),
  ].sort((a, b) => (a.date + (a.start || '99')).localeCompare(b.date + (b.start || '99')))

  return (
    <div className="card plan-times-card">
      <div className="spread">
        <h2>{t('Times')}</h2>
        {canEdit && !adding && <button className="sm no-print" onClick={() => setAdding(true)}>+ {t('Add a time')}</button>}
      </div>
      <ul className="time-list">
        {rows.map((r) => (
          <li key={r.id} className={r.id === 'service' ? 'main' : ''}>
            <span className="time-day">{fmtDate(r.date, { weekday: 'short' })}</span>
            <span className="grow">
              <strong>{r.label}</strong>
              <small>
                {fmtDate(r.date, { month: 'short', day: 'numeric' })}
                {r.start ? ` · ${fmtTime(r.start)}` : ` · ${t('time to be confirmed')}`}
                {r.start && r.end ? ` – ${fmtTime(r.end)}` : ''}
              </small>
            </span>
            <button
              className="sm no-print"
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
              {t('Add to calendar')}
            </button>
            {canEdit && !r.own && (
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
