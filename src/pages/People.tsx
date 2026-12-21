import { useState } from 'react'
import { t } from '../i18n'
import { save, uid, update, useDB } from '../store'
import type { Person, PersonStatus } from '../types'
import { Icon } from '../icons'
import { Avatar, Empty, Field, Header, Modal, VOICES, byName, formData, fullName, partOf } from '../ui'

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
  voice: '',
  instrument: '',
})

const STATUS_LABEL: Record<PersonStatus, string> = { member: 'Member', visitor: 'Visitor', inactive: 'Inactive' }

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
  const [voice, setVoice] = useState('all')
  const [editing, setEditing] = useState<Person | null>(null)

  const needle = q.trim().toLowerCase()
  const list = db.people
    .filter((p) => status === 'all' || p.status === status)
    .filter((p) => voice === 'all' || (voice === 'instrument' ? !!p.instrument : p.voice === voice))
    .filter((p) => !needle || `${fullName(p)} ${p.email} ${p.phone} ${partOf(p)}`.toLowerCase().includes(needle))
    .sort(byName)
  const isNew = editing ? !db.people.some((p) => p.id === editing.id) : false

  return (
    <>
      <Header title={t('People')} sub={t('{n} in the directory', { n: db.people.length })}>
        <button className="primary admin-only" onClick={() => setEditing(blank())}>
          {t('Add person')}
        </button>
      </Header>

      <div className="row" style={{ marginBottom: '1rem' }}>
        <div className="search">
          <Icon name="search" size={16} />
          <input placeholder={t('Search name, email, phone, section')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label={t('Filter by section')}>
          <option value="all">{t('All sections')}</option>
          {VOICES.map((v) => (
            <option key={v} value={v}>
              {t(v)} ({db.people.filter((p) => p.voice === v && p.status !== 'inactive').length})
            </option>
          ))}
          <option value="instrument">{t('Instrumentalists')}</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('Filter by status')}>
          <option value="all">{t('All statuses')}</option>
          <option value="member">{t('Members')}</option>
          <option value="visitor">{t('Visitors')}</option>
          <option value="inactive">{t('Inactive')}</option>
        </select>
      </div>

      <div className="card table-wrap">
        {list.length === 0 ? (
          <Empty>{db.people.length ? t('No matches.') : t('No people yet.')}</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{t('Name')}</th>
                <th>{t('Status')}</th>
                <th>{t('Section')}</th>
                <th>{t('Email')}</th>
                <th>{t('Phone')}</th>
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
                    <span className={`badge ${p.status}`}>{t(STATUS_LABEL[p.status] ?? p.status)}</span>
                  </td>
                  <td>{partOf(p)}</td>
                  <td>{p.email}</td>
                  <td>{p.phone}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <Modal title={isNew ? t('Add person') : t('Edit person')} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              save('people', { ...editing, ...f, status: f.status as PersonStatus })
              setEditing(null)
            }}
          >
            <Field label={t('First name')}>
              <input name="firstName" defaultValue={editing.firstName} required autoFocus />
            </Field>
            <Field label={t('Last name')}>
              <input name="lastName" defaultValue={editing.lastName} />
            </Field>
            <Field label={t('Email')}>
              <input name="email" type="email" defaultValue={editing.email} />
            </Field>
            <Field label={t('Phone')}>
              <input name="phone" defaultValue={editing.phone} />
            </Field>
            <Field label={t('Birthdate')}>
              <input name="birthdate" type="date" defaultValue={editing.birthdate} />
            </Field>
            <Field label={t('Status')}>
              <select name="status" defaultValue={editing.status}>
                <option value="member">{t('Member')}</option>
                <option value="visitor">{t('Visitor')}</option>
                <option value="inactive">{t('Inactive')}</option>
              </select>
            </Field>
            <Field label={t('Voice section')}>
              <select name="voice" defaultValue={editing.voice ?? ''}>
                <option value="">{t('None')}</option>
                {VOICES.map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('Instrument')}>
              <input name="instrument" defaultValue={editing.instrument ?? ''} placeholder={t('e.g. Keys, Guitar, Drums')} />
            </Field>
            <div className="full">
              <Field label={t('Notes')}>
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
                    if (confirm(t('Delete {name}? They will be removed from teams, groups and attendance.', { name: fullName(editing) }))) {
                      deletePerson(editing.id)
                      setEditing(null)
                    }
                  }}
                >
                  {t('Delete')}
                </button>
              )}
              <button className="primary">{t('Save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
