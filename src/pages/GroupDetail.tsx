import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { remove, uid, update, useDB } from '../store'
import type { Group } from '../types'
import { useMe } from './Mine'
import { nextServing } from '../logic/people'
import { Avatar, Empty, Field, Header, Modal, byName, fmtDate, formData, fullName, today } from '../ui'

export default function GroupDetail({ id }: { id: string }) {
  const db = useDB()
  const admin = useIsAdmin()
  const me = useMe()
  const group = db.groups.find((g) => g.id === id)
  const [editing, setEditing] = useState(false)
  const [addId, setAddId] = useState('')
  const [managing, setManaging] = useState(false)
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
  const serving = nextServing(db.plans, today())
  const nextPlan = db.plans.filter((p) => p.date >= today()).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]
  const onNext = new Set((nextPlan?.assignments ?? []).filter((a) => a.status !== 'declined').map((a) => a.personId))
  const servingNext = members.filter((p) => onNext.has(p.id)).length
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
      <div className="group-hero team-band">
        <span className="eyebrow">{[mine ? t('Your group') : t('Group'), leader && t('Led by {name}', { name: fullName(leader) })].filter(Boolean).join(' · ')}</span>
        {group.description && <p className="group-about">{group.description}</p>}
        <div className="person-stats">
          <span><b>{members.length}</b><small>{t('Members')}</small></span>
          {nextPlan && members.length > 0 && (
            <a href={`#/services/${nextPlan.id}`} className={servingNext === members.length ? 'ok' : undefined}>
              <b>{servingNext}/{members.length}</b>
              <small>{t('Serving {date}', { date: fmtDate(nextPlan.date, { weekday: 'short', month: 'short', day: 'numeric' }) })}</small>
            </a>
          )}
          {average !== null && <span><b>{average}%</b><small>{t('Attendance')}</small></span>}
        </div>
        {nextPlan && members.length > 0 && servingNext > 0 && (
          <span className="meter-line" aria-hidden="true"><i style={{ width: `${(servingNext / members.length) * 100}%` }} /></span>
        )}
        {(group.meetingDay || group.location) && <p className="group-meets">{[group.meetingDay, group.location].filter(Boolean).join(' · ')}</p>}
        {admin && members.length > 0 && !leader && <span className="fact wait">{t('No leader yet')}</span>}
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-head">
            <h2>{t('Members ({n})', { n: members.length })}</h2>
            {admin && members.length > 0 && <button className="ghost sm" aria-pressed={managing} onClick={() => setManaging(!managing)}>{managing ? t('Done') : t('Manage')}</button>}
          </div>
          {members.length === 0 ? (
            <Empty>{t('No members yet.')}</Empty>
          ) : !managing ? (
            <ul className="face-grid in-card">
              {members.map((p) => {
                const next = serving.get(p.id)
                return (
                  <li key={p.id}>
                    <a href={`#/people/${p.id}`}>
                      <span className="face"><Avatar name={fullName(p)} photo={p.photo} /></span>
                      <span className="face-text">
                        <strong>{fullName(p)}</strong>
                        {group.leaderId === p.id && <small className="face-role">{t('Leader')}</small>}
                        <small className={`face-next ${next ? (next.pending ? 'wait' : 'on') : ''}`}>
                          {next ? t('Next: {date} · {role}', { date: fmtDate(next.date, { month: 'short', day: 'numeric' }), role: next.position }) : t('Not scheduled')}
                        </small>
                        {sessions.length > 0 && <small className="face-role">{t('Came to {n} of {m}', { n: cameTo(p.id), m: sessions.length })}</small>}
                      </span>
                    </a>
                  </li>
                )
              })}
            </ul>
          ) : (
            <ul className="items member-list">
              {members.map((p) => (
                <li key={p.id}>
                  <a className="member-main" href={`#/people/${p.id}`}>
                    <Avatar name={fullName(p)} photo={p.photo} />
                    <span className="grow">
                      <strong>{fullName(p)}</strong> {group.leaderId === p.id && <span className="badge">{t('Leader')}</span>}
                      <span className={`small member-next ${serving.get(p.id) ? (serving.get(p.id)!.pending ? 'wait' : 'on') : ''}`}>
                        {serving.get(p.id)
                          ? t('Next: {date} · {role}', { date: fmtDate(serving.get(p.id)!.date, { weekday: 'short', month: 'short', day: 'numeric' }), role: serving.get(p.id)!.position })
                          : t('Not scheduled')}
                        {sessions.length > 0 && ` · ${t('Came to {n} of {m}', { n: cameTo(p.id), m: sessions.length })}`}
                      </span>
                    </span>
                  </a>
                  {managing && group.leaderId !== p.id && (
                    <button className="ghost sm admin-only" onClick={() => mut((g) => (g.leaderId = p.id))}>
                      {t('Make leader')}
                    </button>
                  )}
                  {managing && (
                    <button
                      className="ghost sm danger admin-only"
                      aria-label={t('Remove {name}', { name: fullName(p) })}
                      onClick={() =>
                        confirm(t('Remove {name}', { name: fullName(p) }) + '?') &&
                        mut((g) => {
                          g.memberIds = g.memberIds.filter((m) => m !== p.id)
                          if (g.leaderId === p.id) g.leaderId = ''
                        })
                      }
                    >
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(managing || members.length === 0) && <div className="row admin-only add-member" style={{ marginTop: '.75rem' }}>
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
          </div>}
        </div>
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
            <p className="muted small">{admin ? t('No meetings yet. Pick a date and add one to mark who came.') : t('No meetings yet.')}</p>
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
