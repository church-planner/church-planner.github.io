import { sampleDB } from '../seed'
import { useIsAdmin } from '../auth'
import { setDB, useDB } from '../store'
import { useCotisationTotals } from '../cotisations'
import { Birthdays, MySchedule } from './Mine'
import { Avatar, fmtDate, fmtTime, fullName, money, today } from '../ui'

/** Home is kept deliberately short: what is next, what is asked of me, and little else. */
export default function Dashboard() {
  const db = useDB()
  const admin = useIsAdmin()
  const now = today()
  const month = now.slice(0, 7)

  const nextPlan = [...db.plans].filter((p) => p.date >= now).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]
  const upcomingEvents = [...db.events]
    .filter((e) => e.date >= now)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    .slice(0, 3)
  const collected = db.donations.filter((d) => d.date.startsWith(month)).reduce((s, d) => s + d.amount, 0)
  const pending = db.plans
    .filter((p) => p.date >= now)
    .flatMap((p) => p.assignments.filter((a) => a.status === 'pending').map((a) => ({ plan: p, a })))
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const isEmpty = !db.people.length && !db.plans.length && !db.groups.length && !db.events.length
  const songs = nextPlan?.items.filter((i) => i.type === 'song').length ?? 0

  return (
    <>
      <div className="card hero" style={{ marginBottom: '1.1rem' }}>
        <div className="muted small">{fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <h1>{greeting}</h1>
      </div>

      {isEmpty && admin && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h2>Getting started</h2>
          <div className="row">
            <a className="btn primary" href="#/people">
              Add people
            </a>
            {import.meta.env.DEV && <button onClick={() => setDB(sampleDB())}>Try a sample church</button>}
          </div>
        </div>
      )}

      <div className="two-col">
        <div className="stack">
          <div className="card">
            <div className="label">Next service</div>
            {nextPlan ? (
              <>
                <div className="next-title">{nextPlan.title}</div>
                <div className="facts">
                  <span>{fmtDate(nextPlan.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                  <span>{nextPlan.time ? fmtTime(nextPlan.time) : 'Time to be confirmed'}</span>
                  {nextPlan.callTime && <span className="call">Call time {fmtTime(nextPlan.callTime)}</span>}
                  {songs > 0 && <span>{songs} {songs === 1 ? 'song' : 'songs'}</span>}
                </div>
                <a className="btn" href={`#/services/${nextPlan.id}`}>
                  View plan
                </a>
              </>
            ) : (
              <p className="muted">Nothing planned yet.</p>
            )}
          </div>

          <MySchedule />
        </div>

        <div className="stack">
          {admin && pending.length > 0 && (
            <div className="card">
              <div className="label">Waiting for an answer</div>
              <ul className="items">
                {pending.slice(0, 5).map(({ plan, a }) => (
                  <li key={a.id}>
                    <Avatar name={fullName(db.people.find((p) => p.id === a.personId))} />
                    <div className="grow">
                      {fullName(db.people.find((p) => p.id === a.personId))}
                      <div className="muted small">
                        {a.position} · <a href={`#/services/${plan.id}`}>{fmtDate(plan.date, { month: 'short', day: 'numeric' })}</a>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {pending.length > 5 && <p className="muted small">and {pending.length - 5} more</p>}
            </div>
          )}

          {upcomingEvents.length > 0 && (
            <div className="card">
              <div className="spread">
                <div className="label">Coming up</div>
                <a className="small" href="#/calendar">
                  Calendar
                </a>
              </div>
              <ul className="items">
                {upcomingEvents.map((e) => (
                  <li key={e.id}>
                    <div className="grow">{e.title}</div>
                    <span className="muted small">
                      {fmtDate(e.date, { weekday: 'short', month: 'short', day: 'numeric' })}, {fmtTime(e.start)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Birthdays />

          {!admin && <MonthTotal month={month} currency={db.currency} />}

          {admin && (
            <div className="card glance">
              <a href="#/people">
                <strong>{db.people.length}</strong>
                <span>People</span>
              </a>
              <a href="#/finance">
                <strong>{money(collected, db.currency)}</strong>
                <span>This month</span>
              </a>
              <a href="#/checkins">
                <strong>{db.checkins.filter((c) => c.date === now && (c.status === 'present' || c.status === 'late')).length}</strong>
                <span>Present today</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </>
  )
}

function MonthTotal({ month, currency }: { month: string; currency: string }) {
  const { state, months } = useCotisationTotals()
  if (state !== 'ready') return null
  return (
    <a className="card glance-one" href="#/finance">
      <span className="label" style={{ margin: 0 }}>
        Cotisations this month
      </span>
      <strong>{money(months.get(month) ?? 0, currency)}</strong>
    </a>
  )
}
