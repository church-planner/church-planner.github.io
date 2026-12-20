import { useState } from 'react'
import { remove, uid, update, useDB } from '../store'
import type { AssignmentStatus, Plan } from '../types'
import { Avatar, Empty, Field, Header, Modal, byName, fmtDate, formData, fullName } from '../ui'

const NEXT_STATUS: Record<AssignmentStatus, AssignmentStatus> = {
  pending: 'confirmed',
  confirmed: 'declined',
  declined: 'pending',
}

export default function PlanDetail({ id }: { id: string }) {
  const db = useDB()
  const plan = db.plans.find((p) => p.id === id)
  const [editing, setEditing] = useState(false)
  const [songId, setSongId] = useState('')
  const [teamId, setTeamId] = useState('')

  if (!plan)
    return (
      <Empty>
        Plan not found. <a href="#/services">Back to services</a>
      </Empty>
    )

  const mut = (fn: (p: Plan) => void) =>
    update((d) => {
      const p = d.plans.find((x) => x.id === id)
      if (p) fn(p)
    })

  const move = (index: number, dir: -1 | 1) =>
    mut((p) => {
      const j = index + dir
      if (j < 0 || j >= p.items.length) return
      ;[p.items[index], p.items[j]] = [p.items[j], p.items[index]]
    })

  const total = plan.items.reduce((sum, i) => sum + (i.minutes || 0), 0)
  const team = db.teams.find((t) => t.id === teamId)
  const people = [...db.people].filter((p) => p.status !== 'inactive').sort(byName)

  return (
    <>
      <Header
        title={plan.title}
        sub={`${fmtDate(plan.date)}${plan.time ? ' · ' + plan.time : ''}${plan.series ? ' · ' + plan.series : ''}`}
      >
        <a className="btn no-print" href="#/services">
          ← All plans
        </a>
        <button className="no-print" onClick={() => print()}>
          Print
        </button>
        <button className="no-print" onClick={() => setEditing(true)}>
          Edit details
        </button>
      </Header>

      <div className="two-col">
        <div className="card">
          <div className="spread">
            <h2 style={{ margin: 0 }}>Order of service</h2>
            <span className="muted small">{total} min total</span>
          </div>

          {plan.items.length === 0 ? (
            <Empty>Nothing in this plan yet. Add songs and items below.</Empty>
          ) : (
            <ul className="items" style={{ marginTop: '.75rem' }}>
              {plan.items.map((item, i) => (
                <li key={item.id} className={item.type === 'header' ? 'header' : ''}>
                  <div className="grow">
                    {item.type === 'song' && <span className="badge" style={{ marginRight: '.4rem' }}>Song</span>}
                    {item.title}
                    {item.type === 'song' && db.songs.find((s) => s.id === item.songId)?.key && (
                      <span className="muted small"> · Key {db.songs.find((s) => s.id === item.songId)!.key}</span>
                    )}
                    {item.notes && <div className="muted small">{item.notes}</div>}
                  </div>
                  {item.type !== 'header' && (
                    <input
                      className="mins no-print"
                      type="number"
                      min={0}
                      aria-label={`Minutes for ${item.title}`}
                      value={item.minutes}
                      onChange={(e) => mut((p) => (p.items[i].minutes = Math.max(0, Number(e.target.value) || 0)))}
                    />
                  )}
                  {item.type !== 'header' && <span className="muted small">min</span>}
                  <span className="no-print row" style={{ gap: 0 }}>
                    <button className="ghost sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="ghost sm" aria-label="Move down" disabled={i === plan.items.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button className="ghost sm danger" aria-label="Remove" onClick={() => mut((p) => p.items.splice(i, 1))}>
                      ✕
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="stack no-print" style={{ marginTop: '1rem', gap: '.6rem' }}>
            <div className="row">
              <select className="grow" value={songId} onChange={(e) => setSongId(e.target.value)} aria-label="Song to add">
                <option value="">Choose a song…</option>
                {[...db.songs].sort((a, b) => a.title.localeCompare(b.title)).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                    {s.key && ` (${s.key})`}
                  </option>
                ))}
              </select>
              <button
                disabled={!songId}
                onClick={() => {
                  const song = db.songs.find((s) => s.id === songId)
                  if (!song) return
                  mut((p) => p.items.push({ id: uid(), type: 'song', title: song.title, songId, minutes: 5, notes: '' }))
                  setSongId('')
                }}
              >
                Add song
              </button>
            </div>
            <form
              className="row"
              onSubmit={(e) => {
                const f = formData(e)
                const form = e.currentTarget
                mut((p) =>
                  p.items.push({
                    id: uid(),
                    type: f.kind === 'header' ? 'header' : 'item',
                    title: f.title,
                    minutes: f.kind === 'header' ? 0 : Number(f.minutes) || 0,
                    notes: f.notes,
                  }),
                )
                form.reset()
              }}
            >
              <select name="kind" aria-label="Kind">
                <option value="item">Item</option>
                <option value="header">Section header</option>
              </select>
              <input className="grow" name="title" placeholder="e.g. Sermon, Prayer, Offering" required />
              <input name="notes" placeholder="Notes" style={{ width: '8rem' }} />
              <input name="minutes" type="number" min={0} defaultValue={5} style={{ width: '4.5rem' }} aria-label="Minutes" />
              <button>Add</button>
            </form>
          </div>
        </div>

        <div className="card">
          <h2>Team schedule</h2>
          {plan.assignments.length === 0 ? (
            <Empty>No one scheduled yet.</Empty>
          ) : (
            <ul className="items">
              {plan.assignments.map((a, i) => (
                <li key={a.id}>
                  <Avatar name={fullName(db.people.find((p) => p.id === a.personId))} />
                  <div className="grow">
                    <strong>{fullName(db.people.find((p) => p.id === a.personId))}</strong>
                    <div className="muted small">
                      {db.teams.find((t) => t.id === a.teamId)?.name ?? 'Team'} · {a.position}
                    </div>
                  </div>
                  <button
                    className={`badge ${a.status}`}
                    title="Click to change status"
                    onClick={() => mut((p) => (p.assignments[i].status = NEXT_STATUS[a.status]))}
                  >
                    {a.status}
                  </button>
                  <button className="ghost sm danger no-print" aria-label="Remove" onClick={() => mut((p) => p.assignments.splice(i, 1))}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          {db.teams.length === 0 || people.length === 0 ? (
            <p className="muted small no-print">Add people and teams first, then schedule them here.</p>
          ) : (
            <form
              className="stack no-print"
              style={{ gap: '.5rem', marginTop: '1rem' }}
              onSubmit={(e) => {
                const f = formData(e)
                mut((p) =>
                  p.assignments.push({ id: uid(), personId: f.personId, teamId: f.teamId, position: f.position, status: 'pending' }),
                )
              }}
            >
              <select name="personId" required aria-label="Person" defaultValue="">
                <option value="" disabled>
                  Choose a person…
                </option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                  </option>
                ))}
              </select>
              <div className="row">
                <select className="grow" name="teamId" required aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="" disabled>
                    Team…
                  </option>
                  {db.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {team && team.positions.length > 0 ? (
                  <select className="grow" name="position" aria-label="Position" key={team.id}>
                    {team.positions.map((pos) => (
                      <option key={pos}>{pos}</option>
                    ))}
                  </select>
                ) : (
                  <input className="grow" name="position" placeholder="Position" required />
                )}
              </div>
              <button className="primary">Schedule</button>
            </form>
          )}
          <p className="muted small no-print" style={{ marginTop: '.75rem' }}>
            Click a status badge to cycle pending → confirmed → declined.
          </p>
        </div>
      </div>

      {editing && (
        <Modal title="Edit plan details" onClose={() => setEditing(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              mut((p) => Object.assign(p, { title: f.title, date: f.date, time: f.time, series: f.series }))
              setEditing(false)
            }}
          >
            <div className="full">
              <Field label="Title">
                <input name="title" defaultValue={plan.title} required />
              </Field>
            </div>
            <Field label="Date">
              <input name="date" type="date" defaultValue={plan.date} required />
            </Field>
            <Field label="Time">
              <input name="time" type="time" defaultValue={plan.time} />
            </Field>
            <div className="full">
              <Field label="Series">
                <input name="series" defaultValue={plan.series} />
              </Field>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (confirm('Delete this plan and its schedule?')) {
                    remove('plans', plan.id)
                    location.hash = '#/services'
                  }
                }}
              >
                Delete plan
              </button>
              <button className="primary">Save</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
