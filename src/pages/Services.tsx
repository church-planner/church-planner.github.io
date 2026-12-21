import { useState } from 'react'
import { remove, save, uid, update, useDB } from '../store'
import type { Plan, Team } from '../types'
import { Empty, Field, Header, Modal, fmtDate, formData, today, planTimes } from '../ui'

function PlanList({ plans }: { plans: Plan[] }) {
  return (
    <div className="grid">
      {plans.map((p) => {
        const pending = p.assignments.filter((a) => a.status === 'pending').length
        return (
          <a key={p.id} className="card" href={`#/services/${p.id}`}>
            <div className="muted small">
              {fmtDate(p.date)} · {planTimes(p)}
            </div>
            <h2 style={{ margin: '.2rem 0' }}>{p.title}</h2>
            {p.series && <div className="small muted">Series: {p.series}</div>}
            <div className="small" style={{ marginTop: '.5rem' }}>
              {p.items.filter((i) => i.type !== 'header').length} items · {p.assignments.length} scheduled
              {pending > 0 && <span className="badge pending" style={{ marginLeft: '.4rem' }}>{pending} pending</span>}
            </div>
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
  const isNewTeam = team ? !db.teams.some((t) => t.id === team.id) : false

  const sorted = [...db.plans].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const upcoming = sorted.filter((p) => p.date >= today())
  const past = sorted.filter((p) => p.date < today()).reverse()

  return (
    <>
      <Header title="Services" sub="Plan each service and schedule your teams">
        <button className="primary admin-only" onClick={() => setAdding(true)}>
          New plan
        </button>
      </Header>

      <div className="stack">
        <section>
          <h2>Upcoming</h2>
          {upcoming.length ? <PlanList plans={upcoming} /> : <div className="card"><Empty>No upcoming plans. Create one to get started.</Empty></div>}
        </section>

        {past.length > 0 && (
          <section>
            <h2>Past</h2>
            <PlanList plans={past} />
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
              <Empty>No teams yet. Add teams like Worship, Tech or Hospitality, each with its positions.</Empty>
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
