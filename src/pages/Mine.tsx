import { useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../cloud'
import { t } from '../i18n'
import { syncNow, useDB } from '../store'
import type { Assignment, Person, Plan } from '../types'
import { Avatar, downloadIcs, fmtDate, fmtTime, fullName, toast, today } from '../ui'

/** The directory entry whose email matches the signed-in account, if any. */
export function useMe(): Person | undefined {
  const auth = useAuth()
  const db = useDB()
  if (auth.status !== 'member') return undefined
  const email = auth.email.trim().toLowerCase()
  return db.people.find((p) => p.email.trim().toLowerCase() === email)
}

const calendarFile = (plan: Plan, a: Assignment, church: string) =>
  downloadIcs({
    uid: a.id,
    title: `${plan.title} — ${a.position}`,
    date: plan.date,
    // The calendar entry starts when the person has to be there.
    time: plan.callTime || plan.time,
    end: plan.endTime,
    description:
      t('You are serving as {position} at {church}.', { position: a.position, church }) +
      (plan.callTime && plan.time ? ' ' + t('Call time {call}, service starts {start}.', { call: fmtTime(plan.callTime), start: fmtTime(plan.time) }) : ''),
  })

/**
 * Accept / Decline for one of the signed-in person's own serving requests. Both answers stay
 * one click away at all times, so changing your mind after accepting is as easy as accepting.
 */
export function Respond({ plan, a, showBadge = true }: { plan: Plan; a: Assignment; showBadge?: boolean }) {
  const db = useDB()
  const [busy, setBusy] = useState(false)

  const respond = async (status: 'confirmed' | 'declined') => {
    setBusy(true)
    const { error } = await supabase.rpc('respond_to_assignment', { plan_id: plan.id, assignment_id: a.id, new_status: status })
    if (error) toast(error.message)
    else {
      await syncNow()
      if (status === 'confirmed') {
        // Accepting puts it on the app calendar and hands the phone a calendar entry.
        calendarFile(plan, a, db.churchName)
        toast(t('Accepted. It is on your calendar here, and a calendar file was saved for your phone.'))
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
      {a.status === 'confirmed' && (
        <button className="ghost sm" onClick={() => calendarFile(plan, a, db.churchName)}>
          {t('Add to my calendar')}
        </button>
      )}
    </span>
  )
}

/** The signed-in person's own serving requests. */
export function MySchedule() {
  const auth = useAuth()
  const db = useDB()
  const me = useMe()
  if (auth.status !== 'member') return null

  const mine = me
    ? db.plans
        .filter((p) => p.date >= today())
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
        .flatMap((plan) => plan.assignments.filter((a) => a.personId === me.id).map((a) => ({ plan, a })))
    : []

  return (
    <div className="card">
      <div className="label">{t('My schedule')}</div>
      {mine.length === 0 ? (
        <p className="muted" title={me ? undefined : t('No entry in People uses {email} yet', { email: auth.email })}>
          {t("You're not scheduled for anything yet.")}
        </p>
      ) : (
        <ul className="items">
          {mine.map(({ plan, a }) => (
            <li key={a.id} className="wrap">
              <div className="grow">
                <a href={`#/services/${plan.id}`}>
                  <strong>{plan.title}</strong>
                </a>
                <div className="muted small">
                  {fmtDate(plan.date, { weekday: 'short', month: 'short', day: 'numeric' })}, {fmtTime(plan.callTime || plan.time) || t('time to be confirmed')} · {a.position}
                </div>
              </div>
              <Respond plan={plan} a={a} />
            </li>
          ))}
        </ul>
      )}
    </div>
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
            <Avatar name={fullName(p)} />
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
