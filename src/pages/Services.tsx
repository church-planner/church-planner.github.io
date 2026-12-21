import { useState } from 'react'
import { remove, save, uid, update, useDB } from '../store'
import type { Plan, Team } from '../types'
import { Empty, Field, Header, Modal, fmtTime, formData, today } from '../ui'

function PlanList({ plans }: { plans: Plan[] }) {
  return (
    <div className="card rows">
      {plans.map((p) => {
        const d = new Date(p.date + 'T00:00')
        const pending = p.assignments.filter((a) => a.status === 'pending').length
        return (
          <a key={p.id} className="plan-row" href={`#/services/${p.id}`}>
            <span className="date-tile">
              <small>{d.toLocaleDateString(undefined, { month: 'short' })}</small>
              <strong>{d.getDate()}</strong>
            </span>
            <span className="grow">
              <strong>{p.title}</strong>
              <span className="muted small">
                {d.toLocaleDateString(undefined, { weekday: 'long' })} · {p.time ? fmtTime(p.time) : 'Time to be confirmed'}
              </span>
            </span>
            {pending > 0 ? (
              <span className="badge pending">{pending} pending</span>
            ) : (
              p.assignments.length > 0 && <span className="muted small">{p.assignments.length} serving</span>
            )}
          </a>
        )
      })}
    </div>
  )
}

export default function Services() {
  const db = useDB()
  const [adding, setAdding] = useState(false)
  const [team, setTeam] = useState<Team | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const isNewTeam = team ? !db.teams.some((t) => t.id === team.id) : false

  const sorted = [...db.plans].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const upcoming = sorted.filter((p) => p.date >= today())
  const past = sorted.filter((p) => p.date < today()).reverse()

  return (
    <>
      <Header title="Services">
        <button className="primary admin-only" onClick={() => setAdding(true)}>
          New plan
        </button>
      </Header>

      <div className="stack">
        <section>
          <h2>Upcoming</h2>
          {upcoming.length ? (
            <PlanList plans={showAll ? upcoming : upcoming.slice(0, 6)} />
          ) : (
            <div className="card">
              <Empty>No upcoming services.</Empty>
            </div>
          )}
          {upcoming.length > 6 && (
            <button className="ghost" style={{ marginTop: '.5rem' }} onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all ${upcoming.length}`}
            </button>
          )}
        </section>

        {past.length > 0 && (
          <section>
            <button className="ghost" onClick={() => setShowPast(!showPast)}>
              {showPast ? 'Hide past services' : `Past services (${past.length})`}
            </button>
            {showPast && <PlanList plans={past} />}
          </section>
        )}

        <section>
          <div className="spread" style={{ marginBottom: '.75rem' }}>
            <h2 style={{ margin: 0 }}>Teams</h2>
            <button className="admin-only" onClick={() => setTeam({ id: uid(), name: '', positions: [] })}>
              Add team
            </button>
          </div>
          <div className="card table-wrap">
            {db.teams.length === 0 ? (
              <Empty>No teams yet.</Empty>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Team</th>
                    <th>Positions</th>
                  </tr>
                </thead>
                <tbody>
                  {db.teams.map((t) => (
                    <tr key={t.id} className="click" onClick={() => setTeam(t)}>
                      <td>
                        <strong>{t.name}</strong>
                      </td>
                      <td>{t.positions.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {adding && (
        <Modal title="New service plan" onClose={() => setAdding(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              const id = uid()
              save('plans', { id, date: f.date, time: f.time, endTime: f.endTime, callTime: f.callTime, title: f.title, series: f.series, items: [], assignments: [] })
              location.hash = `#/services/${id}/edit`
            }}
          >
            <div className="full">
              <Field label="Title">
                <input name="title" defaultValue="Sunday Worship" required autoFocus />
              </Field>
            </div>
            <Field label="Date">
              <input name="date" type="date" defaultValue={today()} required />
            </Field>
            <Field label="Starts (leave empty if not decided)">
              <input name="time" type="time" defaultValue="09:00" />
            </Field>
            <Field label="Ends (optional)">
              <input name="endTime" type="time" />
            </Field>
            <Field label="Call time for the team (optional)">
              <input name="callTime" type="time" />
            </Field>
            <div className="full">
              <Field label="Series (optional)">
                <input name="series" />
              </Field>
            </div>
            <div className="form-actions">
              <span />
              <button className="primary">Create plan</button>
            </div>
          </form>
        </Modal>
      )}

      {team && (
        <Modal title={isNewTeam ? 'Add team' : 'Edit team'} onClose={() => setTeam(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              const positions = f.positions.split(',').map((s) => s.trim()).filter(Boolean)
              save('teams', { ...team, name: f.name, positions })
              setTeam(null)
            }}
          >
            <div className="full">
              <Field label="Team name">
                <input name="name" defaultValue={team.name} required autoFocus />
              </Field>
            </div>
            <div className="full">
              <Field label="Positions (separate with commas)">
                <input name="positions" defaultValue={team.positions.join(', ')} placeholder="Leader, Vocals, Keys" />
              </Field>
            </div>
            <div className="form-actions">
              {isNewTeam ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (confirm(`Delete the ${team.name} team? Its scheduled assignments are removed from all plans.`)) {
                      update((d) => d.plans.forEach((p) => (p.assignments = p.assignments.filter((a) => a.teamId !== team.id))))
                      remove('teams', team.id)
                      setTeam(null)
                    }
                  }}
                >
                  Delete
                </button>
              )}
              <button className="primary">Save</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
