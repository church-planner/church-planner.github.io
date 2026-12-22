import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../auth'
import { supabase } from '../cloud'
import { t } from '../i18n'
import { syncNow, useDB } from '../store'
import type { Assignment, Person, Plan } from '../types'
import { Avatar, downloadIcs, fmtDate, fmtTime, fullName, googleCalendarUrl, planTimes, toast, today } from '../ui'

/** The directory entry whose email matches the signed-in account, if any. */
export function useMe(): Person | undefined {
  const auth = useAuth()
  const db = useDB()
  if (auth.status !== 'member') return undefined
  const email = auth.email.trim().toLowerCase()
  return db.people.find((p) => p.email.trim().toLowerCase() === email)
}

const calendarEntry = (plan: Plan, a: Assignment, church: string) => ({
    uid: a.id,
    title: `${plan.title} — ${a.position}`,
    date: plan.date,
    // The calendar entry starts when the person has to be there.
    time: plan.callTime || plan.time,
    end: plan.endTime,
    description:
      t('You are serving as {position} at {church}.', { position: a.position, church }) +
      (plan.callTime && plan.time ? ' ' + t('Meeting time {call}, service starts {start}.', { call: fmtTime(plan.callTime), start: fmtTime(plan.time) }) : ''),
})

/** Apple's Calendar can only take an event from a website as a small file, which it opens itself. */
const appleDevice = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)

/** Asks where to put the service. Google opens its own "new event" screen; nothing is saved to the device. */
function AddToCalendar({ plan, a, church, onClose }: { plan: Plan; a: Assignment; church: string; onClose: () => void }) {
  const entry = calendarEntry(plan, a, church)
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal cal-ask" role="dialog" aria-label={t('Add to my calendar?')}>
        <p className="eyebrow">{t('Accepted')}</p>
        <h2>{t('Add to my calendar?')}</h2>
        <p className="muted">
          {plan.title} · {fmtDate(plan.date)}
          <br />
          {planTimes(plan)}
        </p>
        <div className="cal-ask-actions">
          <a className="btn primary" href={googleCalendarUrl(entry)} target="_blank" rel="noopener noreferrer" onClick={onClose}>
            {t('Google Calendar')}
          </a>
          {appleDevice && (
            <button
              onClick={() => {
                downloadIcs(entry)
                onClose()
              }}
            >
              {t('Apple Calendar')}
            </button>
          )}
          <button className="ghost" onClick={onClose}>
            {t('Not now')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/**
 * Accept / Decline for one of the signed-in person's own serving requests. Both answers stay
 * one click away at all times, so changing your mind after accepting is as easy as accepting.
 */
export function Respond({ plan, a, showBadge = true, compact = false }: { plan: Plan; a: Assignment; showBadge?: boolean; compact?: boolean }) {
  const db = useDB()
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false)

  const respond = async (status: 'confirmed' | 'declined') => {
    setBusy(true)
    const { error } = await supabase.rpc('respond_to_assignment', { plan_id: plan.id, assignment_id: a.id, new_status: status })
    if (error) toast(error.message)
    else {
      await syncNow()
      if (status === 'confirmed') {
        // Accepting only confirms. Nothing is downloaded; the person is asked where to add it.
        setAsk(true)
      } else toast(t('Declined. Your leader can see you are not available.'))
    }
    setBusy(false)
  }

  return (
    <span className="row respond no-print">
      {showBadge && a.status !== 'pending' && <span className={`badge ${a.status}`}>{a.status === 'confirmed' ? t('Accepted') : t('Declined')}</span>}
      {a.status !== 'confirmed' && (
        <button className="primary sm" disabled={busy} onClick={() => void respond('confirmed')}>
          {t('Accept')}
        </button>
      )}
      {a.status !== 'declined' && (
        <button className="sm danger" disabled={busy} onClick={() => void respond('declined')}>
          {t('Decline')}
        </button>
      )}
      {a.status === 'confirmed' && !compact && (
        <button className="ghost sm" onClick={() => setAsk(true)}>
          {t('Add to my calendar')}
        </button>
      )}
      {ask && <AddToCalendar plan={plan} a={a} church={db.churchName} onClose={() => setAsk(false)} />}
    </span>
  )
}

/** Everything the signed-in person is asked to serve at: what still needs an answer first, then the rest by month. */
export function MySchedule({ kind = '' }: { kind?: string }) {
  const auth = useAuth()
  const db = useDB()
  const me = useMe()
  const [busy, setBusy] = useState(false)
  if (auth.status !== 'member') return null

  const now = new Date().toTimeString().slice(0, 5)
  const mine = me
    ? db.plans
        .filter((p) => (p.date > today() || (p.date === today() && (!p.time || (p.endTime || '23:59') > now))) && (!kind || p.title.trim() === kind))
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
        .flatMap((plan) => plan.assignments.filter((a) => a.personId === me.id).map((a) => ({ plan, a })))
    : []
  const waiting = mine.filter((x) => x.a.status === 'pending')
  const rest = mine.filter((x) => x.a.status !== 'pending')
  const accepted = rest.filter((x) => x.a.status === 'confirmed').length
  const months = [...new Set(rest.map((x) => x.plan.date.slice(0, 7)))]

  const acceptAll = async () => {
    setBusy(true)
    let failed = 0
    for (const { plan, a } of waiting) {
      const { error } = await supabase.rpc('respond_to_assignment', { plan_id: plan.id, assignment_id: a.id, new_status: 'confirmed' })
      if (error) failed++
    }
    await syncNow()
    setBusy(false)
    toast(failed ? t('{n} could not be accepted. Try again.', { n: failed }) : t('All accepted. Thank you.'))
  }

  const row = ({ plan, a }: { plan: Plan; a: Assignment }) => {
    const unavailable = me?.unavailable?.includes(plan.date)
    return (
      <li key={a.id} className={`my-row ${a.status}`}>
        <a className="date-tile" href={`#/services/${plan.id}`} aria-label={fmtDate(plan.date)}>
          <small>{fmtDate(plan.date, { month: 'short' })}</small>
          <strong>{fmtDate(plan.date, { day: 'numeric' })}</strong>
        </a>
        <div className="grow">
          <a href={`#/services/${plan.id}`}><strong>{plan.title}</strong></a>
          <div className="muted small">
            {fmtDate(plan.date, { weekday: 'long' })} · {plan.callTime
              ? t('Arrive by {time}', { time: fmtTime(plan.callTime) })
              : fmtTime(plan.time) || t('time to be confirmed')}
          </div>
          <div className="my-role">
            <span className="fact">{a.position}</span>
            {unavailable && <span className="fact bad">{t('You said you cannot serve this day')}</span>}
          </div>
        </div>
        <Respond plan={plan} a={a} compact />
      </li>
    )
  }

  if (mine.length === 0)
    return (
      <div className="card">
        <p className="muted" title={me ? undefined : t('No entry in People uses {email} yet', { email: auth.email })}>
          {t("You're not scheduled for anything yet.")}
        </p>
      </div>
    )

  return (
    <>
      <div className="card my-summary">
        <span className="big-total">{mine.length}</span>
        <div className="grow">
          <strong>{mine.length === 1 ? t('service coming up') : t('services coming up')}</strong>
          <span className="facts-line">
            {waiting.length > 0 && <span className="fact wait">{t('{n} need your answer', { n: waiting.length })}</span>}
            {accepted > 0 && <span className="fact ok">{t('{n} accepted', { n: accepted })}</span>}
            {rest.length - accepted > 0 && <span className="fact bad">{t('{n} declined', { n: rest.length - accepted })}</span>}
          </span>
        </div>
      </div>

      {waiting.length > 0 && (
        <div className="card svc-group my-waiting">
          <div className="svc-head spread">
            <span>{t('Needs your answer')}</span>
            {waiting.length > 1 && (
              <button className="primary sm" disabled={busy} onClick={() => void acceptAll()}>
                {busy ? t('Accepting…') : t('Accept all {n}', { n: waiting.length })}
              </button>
            )}
          </div>
          <ul className="my-list">{waiting.map(row)}</ul>
        </div>
      )}

      {months.map((m) => (
        <div key={m} className="card svc-group">
          <div className="svc-head">{fmtDate(`${m}-01`, { month: 'long', year: 'numeric' })}</div>
          <ul className="my-list">{rest.filter((x) => x.plan.date.startsWith(m)).map(row)}</ul>
        </div>
      ))}
    </>
  )
}

/** Birthdays in the current month, soonest first. */
export function Birthdays() {
  const db = useDB()
  const month = today().slice(5, 7)
  const list = db.people
    .filter((p) => p.status !== 'inactive' && p.birthdate.slice(5, 7) === month)
    .sort((a, b) => a.birthdate.slice(8).localeCompare(b.birthdate.slice(8)))
  if (list.length === 0) return null
  return (
    <div className="card">
      <div className="label">{t('Birthdays this month')}</div>
      <ul className="items">
        {list.map((p) => (
          <li key={p.id}>
            <Avatar name={fullName(p)} photo={p.photo} />
            <div className="grow">{fullName(p)}</div>
            <span className="muted small">{fmtDate(p.birthdate, { month: 'short', day: 'numeric' })}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Days the signed-in person cannot serve. They manage these themselves; leaders see them when scheduling. */
export function Availability() {
  const me = useMe()
  const [busy, setBusy] = useState(false)
  const [date, setDate] = useState('')
  if (!me) return null
  const days = (me.unavailable ?? []).filter((d) => d >= today()).sort()

  const store = async (next: string[]) => {
    setBusy(true)
    const { error } = await supabase.rpc('set_my_unavailable', { dates: next })
    if (error) toast(error.message)
    else await syncNow()
    setBusy(false)
  }

  return (
    <div className="card">
      <div className="label">{t("Days I can't serve")}</div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (date && !days.includes(date)) void store([...days, date])
          setDate('')
        }}
      >
        <input className="grow" type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} aria-label={t('Date')} required />
        <button className="sm" disabled={busy}>
          {t('Add')}
        </button>
      </form>
      {days.length === 0 ? (
        <p className="muted small" style={{ marginTop: '.6rem' }}>
          {t('None. Add a date so your leader knows before scheduling you.')}
        </p>
      ) : (
        <ul className="items" style={{ marginTop: '.4rem' }}>
          {days.map((d) => (
            <li key={d}>
              <div className="grow">{fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
              <button className="ghost sm" disabled={busy} aria-label={t('Remove')} onClick={() => void store(days.filter((x) => x !== d))}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
