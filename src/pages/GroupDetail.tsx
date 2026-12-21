import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { remove, uid, update, useDB } from '../store'
import type { Group } from '../types'
import { useMe } from './Mine'
import { Avatar, Empty, Field, Header, Modal, byName, fmtDate, formData, fullName, partOf, today } from '../ui'

export default function GroupDetail({ id }: { id: string }) {
  const db = useDB()
  const admin = useIsAdmin()
  const me = useMe()
  const group = db.groups.find((g) => g.id === id)
  const [editing, setEditing] = useState(false)
  const [addId, setAddId] = useState('')
  const [sessionDate, setSessionDate] = useState(today())

  if (!group)
    return (
      <Empty>
        {t('Group not found.')} <a href="#/groups">{t('Back to groups')}</a>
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
    // The leader heads the list.
    .sort((a, b) => Number(b.id === group.leaderId) - Number(a.id === group.leaderId))
  const leader = members.find((p) => p.id === group.leaderId)
  const mine = !!me && group.memberIds.includes(me.id)
  const cameTo = (personId: string) => group.sessions.filter((x) => x.presentIds.includes(personId)).length
  const possible = group.sessions.length * members.length
  const average = possible ? Math.round((100 * members.reduce((n, p) => n + cameTo(p.id), 0)) / possible) : null
  const candidates = db.people.filter((p) => !group.memberIds.includes(p.id)).sort(byName)
  const sessions = [...group.sessions].sort((a, b) => b.date.localeCompare(a.date))
  const emails = members.map((p) => p.email.trim()).filter((e) => /^[^@\s,;]+@[^@\s,;]+$/.test(e))
  const setPresent = (sessionId: string, ids: string[]) =>
    mut((g) => {
      const sess = g.sessions.find((x) => x.id === sessionId)
      if (sess) sess.presentIds = ids
    })

  return (
    <>
      <Header title={group.name}>
        <a className="btn" href="#/groups">
          ← {t('All groups')}
        </a>
        {admin && emails.length > 0 && (
          <a className="btn" href={`mailto:?bcc=${emails.map(encodeURIComponent).join(',')}&subject=${encodeURIComponent(group.name)}`}>
            {t('Email the group')}
          </a>
        )}
        <button className="admin-only" onClick={() => setEditing(true)}>
          {t('Edit details')}
        </button>
      </Header>
      <div className="card next-up plan-summary group-summary">
        <div className="avatar-stack big" aria-hidden="true">
          {members.slice(0, 5).map((p) => <Avatar key={p.id} name={fullName(p)} photo={p.photo} />)}
          {members.length > 5 && <span className="avatar more">+{members.length - 5}</span>}
        </div>
        <div className="grow">
          <span className="eyebrow">{mine ? t('Your group') : t('Group')}</span>
          <div className="plan-times">
            <span><small>{t('Members')}</small><strong>{members.length}</strong></span>
            <span><small>{t('Leader')}</small><strong>{leader ? fullName(leader) : '—'}</strong></span>
            {group.meetingDay && <span><small>{t('Meets')}</small><strong>{group.meetingDay}</strong></span>}
            {group.location && <span><small>{t('Where')}</small><strong>{group.location}</strong></span>}
            {average !== null && <span><small>{t('Attendance')}</small><strong>{average}%</strong></span>}
          </div>
          {group.description && <p className="muted group-about">{group.description}</p>}
          {members.length === 0 && <span className="fact wait">{t('Add members first.')}</span>}
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h2>{t('Attendance')}</h2>
          <div className="row admin-only add-meeting" style={{ marginBottom: '.75rem' }}>
            <input type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} aria-label={t('Meeting date')} />
            <button
              disabled={!sessionDate || group.sessions.some((s) => s.date === sessionDate)}
              onClick={() => mut((g) => g.sessions.push({ id: uid(), date: sessionDate, presentIds: [] }))}
            >
              {t('Add meeting')}
            </button>
          </div>
          {sessions.length === 0 ? (
            <Empty>{t('No meetings yet.')}</Empty>
          ) : (
            <div className="meetings">
              {sessions.map((s, i) => {
                const here = s.presentIds.filter((x) => group.memberIds.includes(x))
                return (
                  <details key={s.id} className="meeting" open={i === 0 ? true : undefined}>
                    <summary>
                      <strong>{fmtDate(s.date, { weekday: 'short', month: 'short', day: 'numeric' })}</strong>
                      <span className="staff-meter" aria-hidden="true">
                        {here.length > 0 && <i className="ok" style={{ flexGrow: here.length }} />}
                        {members.length - here.length > 0 && <i className="none" style={{ flexGrow: members.length - here.length }} />}
                      </span>
                      <span className="muted small">{t('{n} of {m} present', { n: here.length, m: members.length })}</span>
                    </summary>
                    <div className="att-chips">
                      {members.map((p) => {
                        const on = s.presentIds.includes(p.id)
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className={`att-chip${on ? ' on' : ''}`}
                            aria-pressed={on}
                            disabled={!admin}
                            onClick={() => setPresent(s.id, on ? s.presentIds.filter((x) => x !== p.id) : [...s.presentIds, p.id])}
                          >
                            {on ? '✓ ' : ''}
                            {fullName(p)}
                          </button>
                        )
                      })}
                      {members.length === 0 && <span className="muted small">{t('Add members first.')}</span>}
                    </div>
                    <div className="row admin-only" style={{ marginTop: '.6rem', gap: '.4rem' }}>
                      {members.length > 0 && here.length < members.length && (
                        <button className="sm" onClick={() => setPresent(s.id, members.map((p) => p.id))}>
                          {t('Everyone present')}
                        </button>
                      )}
                      <button
                        className="ghost sm danger"
                        onClick={() => confirm(t('Delete this meeting record?')) && mut((g) => (g.sessions = g.sessions.filter((x) => x.id !== s.id)))}
                      >
                        {t('Delete')}
                      </button>
                    </div>
                  </details>
                )
              })}
            </div>
          )}
        </div>

        <div className="card">
          <h2>{t('Members ({n})', { n: members.length })}</h2>
          {members.length === 0 ? (
            <Empty>{t('No members yet.')}</Empty>
          ) : (
            <ul className="items">
              {members.map((p) => (
                <li key={p.id}>
                  <Avatar name={fullName(p)} photo={p.photo} />
                  <div className="grow">
                    <strong>{fullName(p)}</strong> {group.leaderId === p.id && <span className="badge">{t('Leader')}</span>}
                    <div className="muted small">
                      {[partOf(p), sessions.length > 0 && t('Came to {n} of {m}', { n: cameTo(p.id), m: sessions.length })].filter(Boolean).join(' · ')}
                    </div>
                    {sessions.length > 0 && (
                      <span className="staff-meter member-meter" aria-hidden="true">
                        {cameTo(p.id) > 0 && <i className="ok" style={{ flexGrow: cameTo(p.id) }} />}
                        {sessions.length - cameTo(p.id) > 0 && <i className="none" style={{ flexGrow: sessions.length - cameTo(p.id) }} />}
                      </span>
                    )}
                  </div>
                  {group.leaderId !== p.id && (
                    <button className="ghost sm admin-only" onClick={() => mut((g) => (g.leaderId = p.id))}>
                      {t('Make leader')}
                    </button>
                  )}
                  <button
                    className="ghost sm danger admin-only"
                    aria-label={t('Remove {name}', { name: fullName(p) })}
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
          <div className="row admin-only add-member" style={{ marginTop: '.75rem' }}>
            <select className="grow" value={addId} onChange={(e) => setAddId(e.target.value)} aria-label={t('Person to add')}>
              <option value="">{t('Add a member…')}</option>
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
              {t('Add')}
            </button>
          </div>
        </div>
      </div>

      {editing && (
        <Modal title={t('Edit group')} onClose={() => setEditing(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              mut((g) => Object.assign(g, f))
              setEditing(false)
            }}
          >
            <div className="full">
              <Field label={t('Group name')}>
                <input name="name" defaultValue={group.name} required />
              </Field>
            </div>
            <Field label={t('Meets (day and time)')}>
              <input name="meetingDay" defaultValue={group.meetingDay} />
            </Field>
            <Field label={t('Location')}>
              <input name="location" defaultValue={group.location} />
            </Field>
            <div className="full">
              <Field label={t('Description')}>
                <textarea name="description" rows={3} defaultValue={group.description} />
              </Field>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (confirm(t('Delete {name} and its attendance records?', { name: group.name }))) {
                    remove('groups', group.id)
                    location.hash = '#/groups'
                  }
                }}
              >
                {t('Delete group')}
              </button>
              <button className="primary">{t('Save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
