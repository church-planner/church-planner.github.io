import { useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../cloud'
import { syncNow, useDB } from '../store'
import type { Assignment, Person, Plan } from '../types'
import { Avatar, downloadIcs, fmtDate, fmtTime, fullName, planTimes, toast, today } from '../ui'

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
    description: `You are serving as ${a.position} at ${church}.${plan.callTime && plan.time ? ` Call time ${fmtTime(plan.callTime)}, service starts ${fmtTime(plan.time)}.` : ''}`,
  })

/**
 * Accept / Decline for one of the signed-in person's own serving requests. Both answers stay
 * one click away at all times, so changing your mind after accepting is as easy as accepting.
 */
export function Respond({ plan, a }: { plan: Plan; a: Assignment }) {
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
        toast('Accepted. It is on your calendar here, and a calendar file was saved for your phone.')
      } else toast('Declined. Your leader can see you are not available.')
    }
    setBusy(false)
  }

  return (
    <span className="row respond no-print">
      {a.status !== 'pending' && <span className={`badge ${a.status}`}>{a.status === 'confirmed' ? 'Accepted' : 'Declined'}</span>}
      {a.status !== 'confirmed' && (
        <button className="primary sm" disabled={busy} onClick={() => void respond('confirmed')}>
          Accept
        </button>
      )}
      {a.status !== 'declined' && (
        <button className="sm danger" disabled={busy} onClick={() => void respond('declined')}>
          Decline
        </button>
      )}
      {a.status === 'confirmed' && (
        <button className="ghost sm" onClick={() => calendarFile(plan, a, db.churchName)}>
          Add to my calendar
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
      <h2>My schedule</h2>
      {!me ? (
        <p className="muted small">
          Your sign-in email ({auth.email}) isn't on anyone in the People directory yet. Once an administrator adds it
          to your entry, your serving requests appear here.
        </p>
      ) : mine.length === 0 ? (
        <p className="muted">You have no upcoming serving requests.</p>
      ) : (
        <ul className="items">
          {mine.map(({ plan, a }) => (
            <li key={a.id} className="wrap">
              <div className="grow">
                <strong>{a.position}</strong>{' '}
                <span className="muted small">· {db.teams.find((t) => t.id === a.teamId)?.name ?? 'Team'}</span>
                <div className="muted small">
                  <a href={`#/services/${plan.id}`}>{plan.title}</a> · {fmtDate(plan.date)} · {planTimes(plan)}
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
      <h2>Birthdays this month</h2>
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
