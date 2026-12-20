import { useState } from 'react'
import { save, uid, update, useDB } from '../store'
import type { Person, PersonStatus } from '../types'
import { Icon } from '../icons'
import { Avatar, Empty, Field, Header, Modal, byName, formData, fullName } from '../ui'

const blank = (): Person => ({
  id: uid(),
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  birthdate: '',
  status: 'member',
  household: '',
  notes: '',
})

/** Deletes a person and every reference to them, so no screen shows a dangling id. */
function deletePerson(id: string) {
  update((d) => {
    d.people = d.people.filter((p) => p.id !== id)
    d.plans.forEach((pl) => (pl.assignments = pl.assignments.filter((a) => a.personId !== id)))
    d.groups.forEach((g) => {
      g.memberIds = g.memberIds.filter((m) => m !== id)
      if (g.leaderId === id) g.leaderId = ''
      g.sessions.forEach((s) => (s.presentIds = s.presentIds.filter((m) => m !== id)))
    })
    d.checkins = d.checkins.filter((c) => c.personId !== id)
    // Donations are financial records: keep them, but as anonymous gifts.
    d.donations.forEach((dn) => {
      if (dn.personId === id) dn.personId = ''
    })
  })
}

export default function People() {
  const db = useDB()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const [editing, setEditing] = useState<Person | null>(null)

  const needle = q.trim().toLowerCase()
  const list = db.people
    .filter((p) => status === 'all' || p.status === status)
    .filter((p) => !needle || `${fullName(p)} ${p.email} ${p.phone} ${p.household}`.toLowerCase().includes(needle))
    .sort(byName)
  const isNew = editing ? !db.people.some((p) => p.id === editing.id) : false

  return (
    <>
      <Header title="People" sub={`${db.people.length} in the directory`}>
        <button className="primary admin-only" onClick={() => setEditing(blank())}>
          Add person
        </button>
      </Header>

      <div className="row" style={{ marginBottom: '1rem' }}>
        <div className="search">
          <Icon name="search" size={16} />
          <input placeholder="Search name, email, phone, household" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="all">All statuses</option>
          <option value="member">Members</option>
          <option value="visitor">Visitors</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <div className="card table-wrap">
        {list.length === 0 ? (
          <Empty>{db.people.length ? 'No one matches that search.' : 'No people yet. Add your first person.'}</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Household</th>
                <th>Email</th>
                <th>Phone</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className="click" onClick={() => setEditing(p)}>
                  <td>
                    <div className="who">
                      <Avatar name={fullName(p)} />
                      <strong>{fullName(p)}</strong>
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${p.status}`}>{p.status}</span>
                  </td>
                  <td>{p.household}</td>
                  <td>{p.email}</td>
                  <td>{p.phone}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <Modal title={isNew ? 'Add person' : 'Edit person'} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              save('people', { ...editing, ...f, status: f.status as PersonStatus })
              setEditing(null)
            }}
          >
            <Field label="First name">
              <input name="firstName" defaultValue={editing.firstName} required autoFocus />
            </Field>
            <Field label="Last name">
              <input name="lastName" defaultValue={editing.lastName} />
            </Field>
            <Field label="Email">
              <input name="email" type="email" defaultValue={editing.email} />
            </Field>
            <Field label="Phone">
              <input name="phone" defaultValue={editing.phone} />
            </Field>
            <Field label="Birthdate">
              <input name="birthdate" type="date" defaultValue={editing.birthdate} />
            </Field>
            <Field label="Status">
              <select name="status" defaultValue={editing.status}>
                <option value="member">Member</option>
                <option value="visitor">Visitor</option>
                <option value="inactive">Inactive</option>
              </select>
            </Field>
            <div className="full">
              <Field label="Household (family name — used to group families)">
                <input name="household" defaultValue={editing.household} />
              </Field>
            </div>
            <div className="full">
              <Field label="Notes">
                <textarea name="notes" rows={3} defaultValue={editing.notes} />
              </Field>
            </div>
            <div className="form-actions">
              {isNew ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (confirm(`Delete ${fullName(editing)}? They will be removed from teams, groups and check-ins.`)) {
                      deletePerson(editing.id)
                      setEditing(null)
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
