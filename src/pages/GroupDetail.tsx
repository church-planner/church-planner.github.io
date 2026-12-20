import { useState } from 'react'
import { remove, uid, update, useDB } from '../store'
import type { Group } from '../types'
import { Avatar, Empty, Field, Header, Modal, byName, fmtDate, formData, fullName, today } from '../ui'

export default function GroupDetail({ id }: { id: string }) {
  const db = useDB()
  const group = db.groups.find((g) => g.id === id)
  const [editing, setEditing] = useState(false)
  const [addId, setAddId] = useState('')
  const [sessionDate, setSessionDate] = useState(today())

  if (!group)
    return (
      <Empty>
        Group not found. <a href="#/groups">Back to groups</a>
      </Empty>
    )

  const mut = (fn: (g: Group) => void) =>
    update((d) => {
      const g = d.groups.find((x) => x.id === id)
      if (g) fn(g)
    })

  const members = group.memberIds
    .map((m) => db.people.find((p) => p.id === m))
    .filter((p) => p !== undefined)
    .sort(byName)
  const candidates = db.people.filter((p) => !group.memberIds.includes(p.id)).sort(byName)
  const sessions = [...group.sessions].sort((a, b) => b.date.localeCompare(a.date))

  return (
    <>
      <Header title={group.name} sub={[group.meetingDay, group.location].filter(Boolean).join(' · ')}>
        <a className="btn" href="#/groups">
          ← All groups
        </a>
        <button className="admin-only" onClick={() => setEditing(true)}>
          Edit details
        </button>
      </Header>
      {group.description && <p style={{ marginBottom: '1rem' }}>{group.description}</p>}

      <div className="two-col">
        <div className="card">
          <h2>Attendance</h2>
          <div className="row admin-only" style={{ marginBottom: '.75rem' }}>
            <input type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} aria-label="Meeting date" />
            <button
              disabled={!sessionDate || group.sessions.some((s) => s.date === sessionDate)}
              onClick={() => mut((g) => g.sessions.push({ id: uid(), date: sessionDate, presentIds: [] }))}
            >
              Add meeting
            </button>
          </div>
          {sessions.length === 0 ? (
            <Empty>No meetings recorded. Add a meeting date to take attendance.</Empty>
          ) : (
            <div className="stack">
              {sessions.map((s) => (
                <div key={s.id}>
                  <div className="spread">
                    <h3 style={{ margin: 0 }}>
                      {fmtDate(s.date)}{' '}
                      <span className="muted small">
                        · {s.presentIds.length} of {members.length} present
                      </span>
                    </h3>
                    <button
                      className="ghost sm danger admin-only"
                      onClick={() => confirm('Delete this meeting record?') && mut((g) => (g.sessions = g.sessions.filter((x) => x.id !== s.id)))}
                    >
                      Delete
                    </button>
                  </div>
                  <div className="row" style={{ marginTop: '.35rem', gap: '.25rem 1rem' }}>
                    {members.map((p) => (
                      <label key={p.id} className="row small" style={{ gap: '.3rem' }}>
                        <input
                          type="checkbox"
                          checked={s.presentIds.includes(p.id)}
                          onChange={(e) =>
                            mut((g) => {
                              const sess = g.sessions.find((x) => x.id === s.id)
                              if (!sess) return
                              sess.presentIds = e.target.checked
                                ? [...sess.presentIds, p.id]
                                : sess.presentIds.filter((x) => x !== p.id)
                            })
                          }
                        />
                        {fullName(p)}
                      </label>
                    ))}
                    {members.length === 0 && <span className="muted small">Add members to take attendance.</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2>Members ({members.length})</h2>
          {members.length === 0 ? (
            <Empty>No members yet.</Empty>
          ) : (
            <ul className="items">
              {members.map((p) => (
                <li key={p.id}>
                  <Avatar name={fullName(p)} />
                  <div className="grow">
                    {fullName(p)} {group.leaderId === p.id && <span className="badge">Leader</span>}
                  </div>
                  {group.leaderId !== p.id && (
                    <button className="ghost sm admin-only" onClick={() => mut((g) => (g.leaderId = p.id))}>
                      Make leader
                    </button>
                  )}
                  <button
                    className="ghost sm danger admin-only"
                    aria-label={`Remove ${fullName(p)}`}
                    onClick={() =>
                      mut((g) => {
                        g.memberIds = g.memberIds.filter((m) => m !== p.id)
                        if (g.leaderId === p.id) g.leaderId = ''
                      })
                    }
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="row admin-only" style={{ marginTop: '.75rem' }}>
            <select className="grow" value={addId} onChange={(e) => setAddId(e.target.value)} aria-label="Person to add">
              <option value="">Add a member…</option>
              {candidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {fullName(p)}
                </option>
              ))}
            </select>
            <button
              disabled={!addId}
              onClick={() => {
                mut((g) => g.memberIds.push(addId))
                setAddId('')
              }}
            >
              Add
            </button>
          </div>
        </div>
      </div>

      {editing && (
        <Modal title="Edit group" onClose={() => setEditing(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              mut((g) => Object.assign(g, f))
              setEditing(false)
            }}
          >
            <div className="full">
              <Field label="Group name">
                <input name="name" defaultValue={group.name} required />
              </Field>
            </div>
            <Field label="Meets (day and time)">
              <input name="meetingDay" defaultValue={group.meetingDay} />
            </Field>
            <Field label="Location">
              <input name="location" defaultValue={group.location} />
            </Field>
            <div className="full">
              <Field label="Description">
                <textarea name="description" rows={3} defaultValue={group.description} />
              </Field>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (confirm(`Delete ${group.name} and its attendance records?`)) {
                    remove('groups', group.id)
                    location.hash = '#/groups'
                  }
                }}
              >
                Delete group
              </button>
              <button className="primary">Save</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
