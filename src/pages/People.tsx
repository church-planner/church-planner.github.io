import Screening from './Screening'
import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { nextServing } from '../logic/people'
import { save, uid, update, useDB } from '../store'
import type { Person, PersonStatus } from '../types'
import { Icon } from '../icons'
import { Avatar, Empty, Field, Header, Modal, VOICES, byName, fmtDate, formData, fullName, partOf, today } from '../ui'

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

type Filter = 'all' | 'singers' | 'musicians' | 'noemail'

export default function People() {
  const db = useDB()
  const admin = useIsAdmin()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [editing, setEditing] = useState<Person | null>(null)

  const serving = nextServing(db.plans, today())
  const active = db.people.filter((p) => p.status !== 'inactive')
  const count: Record<Filter, number> = {
    all: db.people.length,
    singers: active.filter((p) => p.voice).length,
    musicians: active.filter((p) => p.instrument).length,
    noemail: active.filter((p) => !p.email.trim()).length,
  }
  const needle = q.trim().toLowerCase()
  const list = db.people
    .filter((p) => status === 'all' || p.status === status)
    .filter((p) => filter === 'all' || (p.status !== 'inactive' && (filter === 'singers' ? !!p.voice : filter === 'musicians' ? !!p.instrument : !p.email.trim())))
    .filter((p) => !needle || `${fullName(p)} ${p.email} ${p.phone} ${partOf(p)}`.toLowerCase().includes(needle))
    .sort((x, y) => Number(x.status === 'inactive') - Number(y.status === 'inactive') || byName(x, y))
  const isNew = editing ? !db.people.some((p) => p.id === editing.id) : false
  const mixed = db.people.some((p) => p.status !== 'member')
  const tabs: [Filter, string][] = [['all', 'All'], ['singers', 'Singers'], ['musicians', 'Musicians']]
  if (admin && count.noemail > 0) tabs.push(['noemail', 'No email'])

  return (
    <>
      <Header title={t('People')}>
        <button className="primary admin-only" onClick={() => setEditing(blank())}>
          {t('Add person')}
        </button>
      </Header>

      {admin && <Screening />}
      <div className="song-tools">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder={t('Search name, email, phone, section')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="seg">
          {tabs.map(([f, label]) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {t(label)} <span className="count quiet">{count[f]}</span>
            </button>
          ))}
        </div>
        {mixed && (
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('Filter by status')}>
            <option value="all">{t('All statuses')}</option>
            <option value="member">{t('Members')}</option>
            <option value="visitor">{t('Visitors')}</option>
            <option value="inactive">{t('Inactive')}</option>
          </select>
        )}
      </div>

      <div className="card song-list">
        {list.length === 0 ? (
          <Empty>{db.people.length ? t('No matches.') : t('No people yet.')}</Empty>
        ) : (
          <ul className="song-rows two people-rows">
            {list.map((p) => {
              const next = serving.get(p.id)
              const roles = [p.voice && t(p.voice), ...(p.instrument ?? '').split(',').map((x) => x.trim())].filter(Boolean) as string[]
              return (
                <li key={p.id} className={p.status === 'inactive' ? 'inactive' : undefined}>
                  <button type="button" className="song-main" onClick={() => setEditing(p)}>
                    <Avatar name={fullName(p)} />
                    <span className="song-text">
                      <strong>
                        {fullName(p)}
                        {p.status !== 'member' && <em className={`badge ${p.status}`}>{t(STATUS_LABEL[p.status] ?? p.status)}</em>}
                      </strong>
                      <small>{roles.length ? roles.join(' · ') : t('No section or instrument yet')}</small>
                      {next ? (
                        <small className={`facts ${next.pending ? 'wait' : 'on'}`}>
                          {t('Next: {date} · {role}', { date: fmtDate(next.date, { weekday: 'short', month: 'short', day: 'numeric' }), role: next.position })}
                          {next.upcoming > 1 ? ` · ${t('+{n} more', { n: next.upcoming - 1 })}` : ''}
                        </small>
                      ) : (
                        p.status !== 'inactive' && <small className="facts">{t('Not scheduled')}</small>
                      )}
                    </span>
                  </button>
                  <span className="contact">
                    {p.phone.trim() && (
                      <a className="listen out" href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>
                        {t('Call')}
                      </a>
                    )}
                    {p.email.trim() ? (
                      <a className="listen out" href={`mailto:${encodeURIComponent(p.email.trim()).replace('%40', '@')}`}>
                        {t('Email')}
                      </a>
                    ) : (
                      admin && p.status !== 'inactive' && <span className="fact wait">{t('No email')}</span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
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
