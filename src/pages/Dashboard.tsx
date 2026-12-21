import { sampleDB } from '../seed'
import { useIsAdmin } from '../auth'
import { setDB, useDB } from '../store'
import { Birthdays, MySchedule } from './Mine'
import { Icon } from '../icons'
import { Avatar, fmtDate, fmtTime, fullName, money, planTimes, today } from '../ui'

export default function Dashboard() {
  const db = useDB()
  const admin = useIsAdmin()
  const now = today()
  const month = now.slice(0, 7)

  const nextPlan = [...db.plans].filter((p) => p.date >= now).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]
  const upcomingEvents = [...db.events]
    .filter((e) => e.date >= now)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    .slice(0, 5)
  const givingThisMonth = db.donations.filter((d) => d.date.startsWith(month)).reduce((s, d) => s + d.amount, 0)
  const pending = db.plans
    .filter((p) => p.date >= now)
    .flatMap((p) => p.assignments.filter((a) => a.status === 'pending').map((a) => ({ plan: p, a })))
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const visitors = db.people.filter((p) => p.status === 'visitor').length
  const isEmpty = !db.people.length && !db.plans.length && !db.groups.length && !db.events.length

  return (
    <>
      <div className="card hero" style={{ marginBottom: '1.1rem' }}>
        <div className="muted small">{fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div>
        <h1>{greeting}</h1>
        <p className="muted">Here's what's happening at {db.churchName}.</p>
      </div>

      {isEmpty && admin && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h2>Getting started</h2>
          <p>
            Start by adding your people, or load an example church to see how everything fits together. You can erase
            the sample data any time from Settings.
          </p>
          <div className="row" style={{ marginTop: '.75rem' }}>
            <a className="btn" href="#/people">
              Add people
            </a>
            <button className="primary" onClick={() => setDB(sampleDB())}>
              Load sample data
            </button>
          </div>
        </div>
      )}

      <div className="two-col">
        <div className="stack">
          <div className="card">
            <h2>Next service</h2>
            {nextPlan ? (
              <>
                <a href={`#/services/${nextPlan.id}`} style={{ fontSize: '1.15rem' }}>
                  <strong>{nextPlan.title}</strong>
                </a>
                <div className="muted small">
                  {fmtDate(nextPlan.date)} · {planTimes(nextPlan)}
                </div>
                {nextPlan.items.length === 0 && <p className="muted small" style={{ marginTop: '.5rem' }}>The order of service has not been added yet.</p>}
                <ul className="items" style={{ marginTop: '.5rem' }}>
                  {nextPlan.items.map((i) => (
                    <li key={i.id} className={i.type === 'header' ? 'header' : ''}>
                      <div className="grow">{i.title}</div>
                      {i.type !== 'header' && <span className="muted small">{i.minutes} min</span>}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted">
                No upcoming plan. <a href="#/services">Create one</a>
              </p>
            )}
          </div>
          <MySchedule />
        </div>

        <div className="stack">
          <div className="card admin-only">
            <h2>Awaiting a response</h2>
            {pending.length === 0 ? (
              <p className="muted">No pending volunteer requests.</p>
            ) : (
              <ul className="items">
                {pending.slice(0, 8).map(({ plan, a }) => (
                  <li key={a.id}>
                    <Avatar name={fullName(db.people.find((p) => p.id === a.personId))} />
                    <div className="grow">
                      {fullName(db.people.find((p) => p.id === a.personId))}
                      <div className="muted small">
                        {a.position} · <a href={`#/services/${plan.id}`}>{fmtDate(plan.date, { month: 'short', day: 'numeric' })}</a>
                      </div>
                    </div>
                    <span className="badge pending">pending</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <h2>Upcoming events</h2>
            {upcomingEvents.length === 0 ? (
              <p className="muted">
                Nothing scheduled. <a href="#/calendar">Open the calendar</a>
              </p>
            ) : (
              <ul className="items">
                {upcomingEvents.map((e) => (
                  <li key={e.id}>
                    <div className="grow">
                      {e.title}
                      <div className="muted small">
                        {fmtDate(e.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {fmtTime(e.start)}
                        {e.room && ` · ${e.room}`}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Birthdays />
        </div>
      </div>

      <h2 style={{ margin: '1.6rem 0 .8rem' }}>At a glance</h2>
      <div className="grid" >
        <a className="card stat-card" href="#/people">
          <span className="stat-icon">
            <Icon name="people" />
          </span>
          <div className="muted small">People</div>
          <div className="stat">{db.people.length}</div>
          <div className="muted small">{visitors} {visitors === 1 ? 'visitor' : 'visitors'}</div>
        </a>
        <a className="card stat-card" href="#/groups">
          <span className="stat-icon">
            <Icon name="groups" />
          </span>
          <div className="muted small">Groups</div>
          <div className="stat">{db.groups.length}</div>
        </a>
        <a className="card stat-card" href="#/finance">
          <span className="stat-icon">
            <Icon name="giving" />
          </span>
          <div className="muted small">Contributions this month</div>
          <div className="stat">{money(givingThisMonth, db.currency)}</div>
        </a>
        <a className="card stat-card" href="#/checkins">
          <span className="stat-icon">
            <Icon name="checkins" />
          </span>
          <div className="muted small">Checked in today</div>
          <div className="stat">{db.checkins.filter((c) => c.date === now).length}</div>
        </a>
      </div>
    </>
  )
}
