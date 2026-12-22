import { useState } from 'react'
import { t } from '../i18n'
import { save, uid, useDB } from '../store'
import { Avatar, Field, Header, Modal, fmtDate, formData, fullName, today } from '../ui'
import { useIsAdmin } from '../auth'
import { useMe } from './Mine'

/** One-tap starters for a choir that has no groups yet. */
const STARTERS = ['Sopranos', 'Altos', 'Tenors', 'Band', 'AVL']

function create(name: string, extra: { description?: string; meetingDay?: string; location?: string } = {}) {
  const id = uid()
  save('groups', { id, name, description: extra.description ?? '', meetingDay: extra.meetingDay ?? '', location: extra.location ?? '', leaderId: '', memberIds: [], sessions: [] })
  location.hash = `#/groups/${id}`
}

export default function Groups() {
  const db = useDB()
  const [adding, setAdding] = useState(false)
  const meId = useMe()?.id
  const person = (id: string) => db.people.find((p) => p.id === id)
  const admin = useIsAdmin()
  const now = today()
  const next = db.plans.filter((p) => p.date >= now).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]
  const on = new Set((next?.assignments ?? []).filter((a) => a.status !== 'declined').map((a) => a.personId))
  const rank = (name: string) => { const i = ['band', 'singer', 'avl'].findIndex((x) => name.trim().toLowerCase().startsWith(x)); return i < 0 ? 9 : i }

  return (
    <>
      <Header title={t('Groups')}>
        <button className="primary admin-only" onClick={() => setAdding(true)}>
          {t('New group')}
        </button>
      </Header>

      {db.groups.length === 0 ? (
        <div className="card group-empty">
          <h2>{t('No groups yet.')}</h2>
          <p className="muted">{t('Groups are for sections and small teams: who is in them, who leads, and who came to each practice.')}</p>
          <div className="row admin-only" style={{ gap: '.5rem', marginTop: '.9rem' }}>
            {STARTERS.map((name) => (
              <button key={name} onClick={() => create(t(name))}>
                + {t(name)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="group-grid">
          {[...db.groups]
            .sort((a, b) => Number(b.memberIds.includes(meId ?? '')) - Number(a.memberIds.includes(meId ?? '')) || rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
            .map((g) => {
              const members = g.memberIds.map(person).filter((p) => p !== undefined)
              const last = [...g.sessions].sort((a, b) => b.date.localeCompare(a.date))[0]
              const mine = !!meId && g.memberIds.includes(meId)
              return (
                <a key={g.id} className={`card group-card${mine ? ' mine' : ''}`} href={`#/groups/${g.id}`}>
                  <div className="group-top">
                    <div className="grow">
                      {mine && <span className="eyebrow">{t('Your group')}</span>}
                      <h2>{g.name}</h2>
                    </div>
                    <span className="group-count"><b>{members.length}</b><small>{members.length === 1 ? t('member') : t('members')}</small></span>
                  </div>
                  {members.length === 0 ? (
                    <p className="muted small">{t('No members yet.')}</p>
                  ) : (
                    <div className="group-people">
                      <div className="avatar-stack">
                        {members.slice(0, 6).map((p) => (
                          <Avatar key={p.id} name={fullName(p)} photo={p.photo} />
                        ))}
                        {members.length > 6 && <span className="avatar more">+{members.length - 6}</span>}
                      </div>
                      <span className="group-names">{members.map((p) => p.firstName || fullName(p)).join(', ')}</span>
                    </div>
                  )}
                  <div className="group-facts">
                    {g.leaderId && person(g.leaderId)
                      ? <span className="fact">{t('Led by {name}', { name: fullName(person(g.leaderId)) })}</span>
                      : admin && members.length > 0 && <span className="fact wait">{t('No leader yet')}</span>}
                    {next && members.length > 0 && (
                      <span className={`fact ${members.every((p) => on.has(p.id)) ? 'ok' : ''}`}>
                        {t('{n} of {m} serving {date}', { n: members.filter((p) => on.has(p.id)).length, m: members.length, date: fmtDate(next.date, { weekday: 'short', month: 'short', day: 'numeric' }) })}
                      </span>
                    )}
                    {(g.meetingDay || g.location) && <span className="fact">{[g.meetingDay, g.location].filter(Boolean).join(' · ')}</span>}
                    {last && (
                      <span className="fact">
                        {t('Last met {date}', { date: fmtDate(last.date, { month: 'short', day: 'numeric' }) })} · {t('{n} of {m} present', { n: last.presentIds.length, m: members.length })}
                      </span>
                    )}
                  </div>
                </a>
              )
            })}
        </div>
      )}

      {adding && (
        <Modal title={t('New group')} onClose={() => setAdding(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              create(f.name, f)
            }}
          >
            <div className="full">
              <Field label={t('Group name')}>
                <input name="name" required autoFocus />
              </Field>
            </div>
            <Field label={t('Meets (day and time)')}>
              <input name="meetingDay" placeholder={t('Wednesday 7:00 PM')} />
            </Field>
            <Field label={t('Location')}>
              <input name="location" />
            </Field>
            <div className="full">
              <Field label={t('Description')}>
                <textarea name="description" rows={3} />
              </Field>
            </div>
            <div className="form-actions">
              <span />
              <button className="primary">{t('Create group')}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
