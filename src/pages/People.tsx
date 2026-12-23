import { attendanceSummary } from '../logic/attendanceSummary'
import Screening from './Screening'
import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { nextServing } from '../logic/people'
import { supabase } from '../cloud'
import { save, syncNow, uid, update, useDB } from '../store'
import { useMe } from './Mine'
import { useNewAuditions } from './Audition'
import { AskToServe, InviteToJoin } from './PeopleActions'
import type { Person, PersonStatus } from '../types'
import { Icon } from '../icons'
import { Avatar, Empty, Field, Header, Modal, VOICES, byName, fmtDate, formData, fullName, partOf, squarePhoto, toast, today } from '../ui'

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


export default function People({ id }: { id?: string }) {
  return id ? <PersonDetail id={id} /> : <PeopleList />
}

function PeopleList() {
  const db = useDB()
  const admin = useIsAdmin()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState<Person | null>(null)
  const [inviting, setInviting] = useState(false)
  const newAuditions = useNewAuditions(admin)

  const serving = nextServing(db.plans, today())
  const active = db.people.filter((p) => p.status !== 'inactive')
  // The choir's own groups (Band, Singers, AVL…) are how people are sorted and filtered.
  const rank = (name: string) => { const i = ['band', 'singer', 'avl'].findIndex((x) => name.trim().toLowerCase().startsWith(x)); return i < 0 ? 9 : i }
  const groups = db.groups.filter((g) => g.memberIds.some((id) => db.people.some((p) => p.id === id))).sort((x, y) => rank(x.name) - rank(y.name) || x.name.localeCompare(y.name))
  const groupsOf = (p: Person) => groups.filter((g) => g.memberIds.includes(p.id))
  const noEmail = active.filter((p) => !p.email.trim()).length
  const needle = q.trim().toLowerCase()
  const list = db.people
    .filter((p) => status === 'all' || p.status === status)
    .filter((p) => filter === 'all' || (filter === 'waiting' ? !!serving.get(p.id)?.pending : filter === 'scheduled' ? serving.has(p.id) : filter === 'noemail' ? p.status !== 'inactive' && !p.email.trim() : groups.find((g) => g.id === filter)?.memberIds.includes(p.id)))
    .filter((p) => !needle || `${fullName(p)} ${p.email} ${p.phone} ${partOf(p)} ${groupsOf(p).map((g) => g.name).join(' ')}`.toLowerCase().includes(needle))
    .sort((x, y) => Number(x.status === 'inactive') - Number(y.status === 'inactive') || byName(x, y))
  const waitingCount = db.people.filter((p) => serving.get(p.id)?.pending).length
  const scheduledCount = db.people.filter((p) => serving.has(p.id)).length
  const mixed = db.people.some((p) => p.status !== 'member')
  const tabs: [string, string, number][] = [['all', t('All'), db.people.length], ...groups.slice(0, 4).map((g): [string, string, number] => [g.id, g.name, g.memberIds.filter((id) => db.people.some((p) => p.id === id)).length])]
  if (admin && noEmail > 0) tabs.push(['noemail', t('No email'), noEmail])
  // With nothing typed and no filter, the list reads group by group.
  const sections: { name: string; leaderId?: string; href?: string; people: Person[] }[] =
    filter === 'all' && !needle && groups.length > 0
      ? [...groups.map((g) => ({ name: g.name, leaderId: g.leaderId, href: `#/groups/${g.id}`, people: list.filter((p) => groupsOf(p)[0]?.id === g.id) })), { name: t('Not in a group'), people: list.filter((p) => !groupsOf(p).length) }].filter((x) => x.people.length)
      : [{ name: '', people: list }]

  return (
    <>
      <Header title={t('People')}>
        {admin && (
          <a className="btn" href="#/auditions">
            {t('Auditions')} {newAuditions > 0 && <span className="count">{newAuditions}</span>}
          </a>
        )}
        {admin && <button onClick={() => setInviting(true)}>{t('Invite to join')}</button>}
        <button className="primary admin-only" onClick={() => setEditing(blank())}>
          {t('Add person')}
        </button>
      </Header>
      {inviting && <InviteToJoin onClose={() => setInviting(false)} />}

      {admin && <Screening />}
      {db.people.length > 0 && (
        <div className="my-summary people-summary">
          <button type="button" className={`next${filter === 'all' ? ' on' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            <b>{db.people.length}</b><small>{t('People')}</small>
          </button>
          <button type="button" className={`yes${filter === 'scheduled' ? ' on' : ''}`} aria-pressed={filter === 'scheduled'} onClick={() => setFilter(filter === 'scheduled' ? 'all' : 'scheduled')}>
            <b>{scheduledCount}</b><small>{t('Scheduled')}</small>
          </button>
          <button type="button" className={`${waitingCount ? 'ask' : 'zero'}${filter === 'waiting' ? ' on' : ''}`} aria-pressed={filter === 'waiting'} onClick={() => setFilter(filter === 'waiting' ? 'all' : 'waiting')}>
            <b>{waitingCount}</b><small>{t('To answer')}</small>
          </button>
        </div>
      )}
      <div className="song-tools">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder={t('Search name, email, phone, section')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="seg">
          {tabs.map(([f, label, n]) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {label} <span className="count quiet">{n}</span>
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

      {list.length === 0 ? (
        <div className="card"><Empty>{db.people.length ? t('No matches.') : t('No people yet.')}</Empty></div>
      ) : (
        <div className="team-wall">
          {sections.map((section) => {
            const leader = db.people.find((x) => x.id === section.leaderId)
            return (
              <section key={section.name || 'all'}>
                {section.name && (
                  <header className="team-band">
                    <h2>{section.name}</h2>
                    <span>
                      {section.people.length === 1 ? t('1 person') : t('{n} people', { n: section.people.length })}
                      {leader ? ` · ${t('Led by {name}', { name: fullName(leader) })}` : ''}
                    </span>
                    {section.href && <a href={section.href}>{t('Open group')} →</a>}
                  </header>
                )}
                <ul className="face-grid">
                  {/* The leader comes first in their own team. */}
                  {[...section.people].sort((x, y) => Number(y.id === section.leaderId) - Number(x.id === section.leaderId)).map((p) => {
                    const next = serving.get(p.id)
                    const parts = [p.voice && t(p.voice), ...(p.instrument ?? '').split(',').map((x) => x.trim())].filter(Boolean) as string[]
                    // Someone with no voice or instrument filled in is described by their group.
                    const roles = parts.length ? parts : groupsOf(p).map((g) => g.name)
                    return (
                      <li key={p.id} className={p.status === 'inactive' ? 'inactive' : undefined}>
                        <a href={`#/people/${p.id}`}>
                          <span className="face"><Avatar name={fullName(p)} photo={p.photo} /></span>
                          <span className="face-text">
                            <strong>{fullName(p)}</strong>
                            <small className="face-role">
                              {p.id === section.leaderId ? `${t('Leader')} · ` : ''}
                              {p.status !== 'member' ? `${t(STATUS_LABEL[p.status] ?? p.status)} · ` : ''}
                              {roles.length ? roles.slice(0, 3).join(' · ') + (roles.length > 3 ? ` +${roles.length - 3}` : '') : t('Not in a group yet')}
                            </small>
                            {next ? (
                              <small className={`face-next ${next.pending ? 'wait' : 'on'}`}>
                                <i>{fmtDate(next.date, { month: 'short', day: 'numeric' })}</i>{next.position}
                              </small>
                            ) : (
                              p.status !== 'inactive' && <small className="face-next">{t('Not scheduled')}</small>
                            )}
                            {admin && p.status !== 'inactive' && !p.email.trim() && <em className="fact wait">{t('No email')}</em>}
                          </span>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      {editing && <PersonEditor person={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

/** A button that opens the phone's photo picker (or camera) and hands back a small square picture. */
function PhotoButton({ label, onPick }: { label: string; onPick: (photo: string) => void }) {
  return (
    <label className="btn sm photo-button">
      {label}
      <input
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          try {
            onPick(await squarePhoto(file))
          } catch {
            toast(t('That picture could not be read. Try another one.'))
          }
        }}
      />
    </label>
  )
}

/** The add / edit form, shared by the list and the person page. */
function PersonEditor({ person: editing, onClose, onDelete }: { person: Person; onClose: () => void; onDelete?: () => void }) {
  const db = useDB()
  const isNew = !db.people.some((p) => p.id === editing.id)
  const setEditing = (_: null) => onClose()
  const [photo, setPhoto] = useState(editing.photo ?? '')
  return (
        <Modal title={isNew ? t('Add person') : t('Edit person')} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              save('people', { ...editing, ...f, photo, status: f.status as PersonStatus, sex: f.sex as Person['sex'] })
              setEditing(null)
            }}
          >
            <div className="photo-pick">
              <Avatar name={fullName(editing) || '?'} photo={photo} />
              <PhotoButton label={photo ? t('Change photo') : t('Add a photo')} onPick={setPhoto} />
              {photo && <button type="button" className="ghost sm" onClick={() => setPhoto('')}>{t('Remove photo')}</button>}
            </div>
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
            <Field label={t('Date of birth (optional)')}>
              <input name="birthdate" type="date" defaultValue={editing.birthdate} max={today()} />
            </Field>
            <Field label={t('Sex (optional)')}>
              <select name="sex" defaultValue={editing.sex ?? ''}>
                <option value="">{t('Not given')}</option>
                <option value="female">{t('Female')}</option>
                <option value="male">{t('Male')}</option>
              </select>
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
                      onDelete?.()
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
  )
}

const age = (birthdate: string, now: string) => {
  const years = Number(now.slice(0, 4)) - Number(birthdate.slice(0, 4))
  return now.slice(5) < birthdate.slice(5) ? years - 1 : years
}

/** Ten bare digits read as a phone number; anything already formatted is left as typed. */
const nicePhone = (raw: string) => {
  const x = raw.trim()
  return /^\d{10}$/.test(x) ? `(${x.slice(0, 3)}) ${x.slice(3, 6)}-${x.slice(6)}` : x
}

/** One person on their own page: how to reach them, what they do, and when they serve. */
function PersonDetail({ id }: { id: string }) {
  const db = useDB()
  const admin = useIsAdmin()
  const [editing, setEditing] = useState(false)
  const [action, setAction] = useState<'' | 'serve' | 'join'>('')
  const [allDates, setAllDates] = useState(false)
  const me = useMe()
  const p = db.people.find((x) => x.id === id)
  // Anyone can set the picture on their own entry; the database only lets them touch their own.
  const setMyPhoto = async (photo: string) => {
    const { error } = await supabase.rpc('set_my_photo', { photo })
    if (error) return toast(error.message)
    await syncNow()
    toast(photo ? t('Photo saved.') : t('Photo removed.'))
  }
  if (!p)
    return (
      <Empty>
        {t('Person not found.')} <a href="#/people">{t('Back to people')}</a>
      </Empty>
    )
  const now = today()
  const name = fullName(p)
  const turns = db.plans
    .flatMap((pl) => pl.assignments.filter((a) => a.personId === p.id).map((a) => ({ plan: pl, a })))
    .sort((x, y) => (x.plan.date + x.plan.time).localeCompare(y.plan.date + y.plan.time))
  // One line per service: someone leading, praying and singing on the same Sunday is still one date.
  const byPlan = [...new Set(turns.map((x) => x.plan))].map((plan) => {
    const mine = turns.filter((x) => x.plan === plan).map((x) => x.a)
    const live = mine.filter((a) => a.status !== 'declined')
    const status: 'pending' | 'confirmed' | 'declined' = live.some((a) => a.status === 'pending') ? 'pending' : live.length ? 'confirmed' : 'declined'
    return { plan, status, roles: [...new Set((live.length ? live : mine).map((a) => a.position))] }
  })
  const ahead = byPlan.filter((x) => x.plan.date >= now)
  const coming = ahead.filter((x) => x.status !== 'declined')
  const waiting = ahead.filter((x) => x.status === 'pending').length
  const attendance = attendanceSummary(db.checkins, p.id, now)
  const groups = db.groups.filter((g) => g.memberIds.includes(p.id))
  const away = (p.unavailable ?? []).filter((d) => d >= now).sort()
  const hasBirth = /^\d{4}-\d{2}-\d{2}$/.test(p.birthdate)
  const instruments = (p.instrument ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const details: [string, string][] = ([
    [t('Email'), admin || me?.id === p.id ? p.email.trim() : ''],
    [t('Phone'), nicePhone(p.phone)],
    [t('Birthday'), hasBirth ? fmtDate(p.birthdate, { month: 'long', day: 'numeric' }) + (admin ? ` · ${t('{n} years', { n: age(p.birthdate, now) })}` : '') : ''],
    [t('Sex'), p.sex === 'female' ? t('Female') : p.sex === 'male' ? t('Male') : ''],
  ] as [string, string][]).filter(([, v]) => v)
  const STATUS = { confirmed: ['ok', 'Confirmed'], pending: ['wait', 'No answer yet'], declined: ['bad', 'Declined'] } as const
  return (
    <>
      <Header title={name}>
        <a className="btn" href="#/people">← {t('All people')}</a>
        <button className="admin-only" onClick={() => setEditing(true)}>{t('Edit person')}</button>
      </Header>
      {action === 'serve' && <AskToServe person={p} onClose={() => setAction('')} />}
      {action === 'join' && <InviteToJoin email={p.email} onClose={() => setAction('')} />}

      <div className="card song-hero person-hero">
        <div className="hero-face">
          <Avatar name={name} photo={p.photo} />
          {me?.id === p.id && (
            <span className="row no-print">
              <PhotoButton label={p.photo ? t('Change photo') : t('Add a photo')} onPick={(x) => void setMyPhoto(x)} />
              {p.photo && <button className="ghost sm" onClick={() => void setMyPhoto('')}>{t('Remove photo')}</button>}
            </span>
          )}
        </div>
        <div className="grow">
          <span className="eyebrow">{t(STATUS_LABEL[p.status] ?? p.status)}{coming[0] ? ` · ${t('Next: {date} · {role}', { date: fmtDate(coming[0].plan.date, { weekday: 'short', month: 'short', day: 'numeric' }), role: coming[0].roles[0] })}` : ''}</span>
          <div className="person-chips">
            {groups.map((g) => (
              <a key={g.id} className="chip" href={`#/groups/${g.id}`}>{g.name}{g.leaderId === p.id ? ` · ${t('Leader')}` : ''}</a>
            ))}
            {p.voice && <span className="chip plain">{t(p.voice)}</span>}
            {instruments.map((x) => <span key={x} className="chip plain">{x}</span>)}
            {!groups.length && !p.voice && !instruments.length && <span className="fact wait">{t('Not in a group yet')}</span>}
          </div>
          <div className="person-stats">
            <span><b>{coming.length}</b><small>{t('Coming up')}</small></span>
            <span className={waiting ? 'wait' : undefined}><b>{waiting}</b><small>{t('To answer')}</small></span>
            <span><b>{attendance.service.recorded ? `${attendance.service.attended}/${attendance.service.recorded}` : '–'}</b><small>{t('Attended')}</small></span>
          </div>
        </div>
        <div className="song-actions">
          {admin && <button className="primary" onClick={() => setAction('serve')}>{t('Ask to serve')}</button>}
          {p.phone.trim() && <a className="btn" href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{t('Call')}</a>}
          {p.email.trim() && <a className="btn" href={`mailto:${encodeURIComponent(p.email.trim()).replace('%40', '@')}`}>{t('Email')}</a>}
          {admin && <button onClick={() => setAction('join')}>{t('Invite to join')}</button>}
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h2>{t('Serving')}</h2>
          {admin && (
            <details>
              <summary>{t('Attendance and responses')}</summary>
              <dl className="kv person-kv">
                <span><dt>{t('Upcoming accepted')}</dt><dd>{ahead.filter(x => x.status === 'confirmed').length}</dd></span>
                <span><dt>{t('Upcoming declined')}</dt><dd>{ahead.filter(x => x.status === 'declined').length}</dd></span>
                <span><dt>{t('Services attended')}</dt><dd>{attendance.service.attended} / {attendance.service.recorded}</dd></span>
                <span><dt>{t('Rehearsals attended')}</dt><dd>{attendance.rehearsal.attended} / {attendance.rehearsal.recorded}</dd></span>
                <span><dt>{t('Last service attended')}</dt><dd>{attendance.service.last ? fmtDate(attendance.service.last) : '—'}</dd></span>
                <span><dt>{t('Days away ahead')}</dt><dd>{away.length}</dd></span>
              </dl>
              <p className="muted small">{t('Only marked sessions count. Late arrivals count as attended.')}</p>
            </details>
          )}
          {ahead.length === 0 && <p className="muted">{t('Not scheduled')}</p>}
          {(allDates ? ahead : ahead.slice(0, 4)).map(({ plan, roles, status }) => (
            <a key={plan.id} className="use-row" href={`#/services/${plan.id}`}>
              <span className="next-date sm"><small>{fmtDate(plan.date, { month: 'short' })}</small><b>{fmtDate(plan.date, { day: 'numeric' })}</b></span>
              <span className="grow"><strong>{plan.title}</strong><small>{[fmtDate(plan.date, { weekday: 'short' }), ...roles].filter(Boolean).join(' · ')}</small></span>
              <em className={`fact ${STATUS[status][0]}`}>{t(STATUS[status][1])}</em>
            </a>
          ))}
          {ahead.length > 4 && (
            <button className="ghost sm show-all" aria-expanded={allDates} onClick={() => setAllDates(!allDates)}>
              {allDates ? t('Show fewer') : t('Show all {n}', { n: ahead.length })}
            </button>
          )}
        </div>
        {(details.length > 0 || away.length > 0 || (admin && (p.notes || !p.email.trim()))) && (
          <div className="card">
            <h2>{t('Details')}</h2>
            {details.length > 0 && (
              <dl className="kv person-kv">
                {details.map(([label, value]) => (
                  <span key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {label === t('Email') ? <a href={`mailto:${encodeURIComponent(value).replace('%40', '@')}`}>{value}</a>
                        : label === t('Phone') ? <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{value}</a>
                        : value}
                    </dd>
                  </span>
                ))}
              </dl>
            )}
            {admin && !p.email.trim() && <p><span className="fact wait">{t('No email')}</span></p>}
            {away.length > 0 && (
              <>
                <span className="label person-label">{t('Cannot serve')}</span>
                <p className="person-away">{away.slice(0, 8).map((d) => fmtDate(d, { month: 'short', day: 'numeric' })).join(' · ')}</p>
              </>
            )}
            {admin && p.notes && (
              <>
                <span className="label person-label">{t('Notes')}</span>
                <p className="song-notes">{p.notes}</p>
              </>
            )}
          </div>
        )}
      </div>
      {editing && <PersonEditor person={p} onClose={() => setEditing(false)} onDelete={() => (location.hash = '#/people')} />}
    </>
  )
}
