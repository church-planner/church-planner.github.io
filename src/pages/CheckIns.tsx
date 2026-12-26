import { outsideChoir } from '../logic/roster'
import { Fragment, useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { update, useDB } from '../store'
import type { AttendanceStatus, CheckIn } from '../types'
import { Avatar, Empty, Header, byName, fmtDate, fmtTime, fullName, partOf, today } from '../ui'

const STATUSES: [AttendanceStatus, string][] = [
  ['present', 'On time'],
  ['late', 'Late'],
  ['absent', 'Absent'],
  ['excused', 'Excused'],
]

/** Attendance sheet: pick a rehearsal or a service, then mark each member. */
export default function Attendance({ sessionId = '' }: { sessionId?: string }) {
  const db = useDB()
  const [query, setQuery] = useState('')
  const [remaining, setRemaining] = useState(false)
  const admin = useIsAdmin()
  // Opened from a service page (#/checkins/<service id>): start on that service.
  const fromPlan = db.plans.some((p) => p.id === sessionId)
  const [kind, setKind] = useState<CheckIn['kind']>(fromPlan ? 'service' : 'rehearsal')
  const [picked, setPicked] = useState(fromPlan ? sessionId : '')

  // Rehearsals come from the calendar, services from the service plans.
  const sessions = (
    kind === 'service'
      ? db.plans.map((p) => ({ id: p.id, title: p.title, date: p.date, time: p.time }))
      : db.events.filter((e) => /rehears|répét|repet/i.test(e.title)).map((e) => ({ id: e.id, title: e.title, date: e.date, time: e.start }))
  ).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  // Default: today's session, else the most recent one, else the next one.
  const past = sessions.filter((s) => s.date <= today())
  const session = sessions.find((s) => s.id === picked) ?? past[past.length - 1] ?? sessions[0]
  // Keep the list short: everything already held, plus the next two.
  const choices = [...past, ...sessions.filter((s) => s.date > today()).slice(0, 2)].reverse()
  if (session && !choices.some((s) => s.id === session.id)) choices.unshift(session)

  const at = choices.findIndex((s) => s.id === session?.id)
  const step = (by: number) => { const next = choices[at + by]; if (next) { setPicked(next.id); setRemaining(false); setQuery('') } }
  // Attendance is for the choir only: the preachers are never listed, even when they are on the service.
  const guests = outsideChoir(db.groups)
  const marks = new Map(db.checkins.filter((c) => c.sessionId === session?.id && !guests.has(c.personId)).map((c) => [c.personId, c.status]))
  const count = (s: AttendanceStatus) => db.people.filter((p) => marks.get(p.id) === s).length
  const order = (v?: string) => (['Soprano', 'Alto', 'Tenor', 'Bass'].indexOf(v ?? '') + 5) % 5
  // For a service: who is scheduled on it, and as what. They come first.
  const plan = kind === 'service' ? db.plans.find((p) => p.id === session?.id) : undefined
  const roleOf = new Map((plan?.assignments ?? []).filter((a) => a.status !== 'declined' && !guests.has(a.personId)).map((a) => [a.personId, a.position]))
  // At a rehearsal the sheet reads group by group (Band, Singers, AVL), like the People page.
  const rank = (name: string) => { const i = ['band', 'singer', 'avl'].findIndex((x) => name.trim().toLowerCase().startsWith(x)); return i < 0 ? 9 : i }
  const groups = [...db.groups].sort((x, y) => rank(x.name) - rank(y.name) || x.name.localeCompare(y.name))
  const groupOf = (id: string) => groups.findIndex((g) => g.memberIds.includes(id))
  const groupName = (id: string) => groups[groupOf(id)]?.name ?? t('Not in a group')
  const place = (id: string) => (groupOf(id) < 0 ? 99 : groupOf(id))
  const roster = db.people
    .filter((p) => !guests.has(p.id) && (p.status === 'member' || marks.has(p.id) || roleOf.has(p.id)))
    .sort((a, b) => Number(roleOf.has(b.id)) - Number(roleOf.has(a.id)) || (roleOf.size ? 0 : place(a.id) - place(b.id)) || order(a.voice) - order(b.voice) || byName(a, b))
  // How often each person has been here (present or late) across everything of this kind marked so far.
  const history = new Map<string, { n: number; here: number }>()
  for (const c of db.checkins) {
    if (c.kind !== kind) continue
    const h = history.get(c.personId) ?? { n: 0, here: 0 }
    h.n++
    if (c.status === 'present' || c.status === 'late') h.here++
    history.set(c.personId, h)
  }
  const expected = roster.filter((p) => !roleOf.size || roleOf.has(p.id))
  const here = count('present') + count('late')
  const unmarked = roster.filter((p) => !marks.has(p.id)).length
  const RING: Record<string, string> = { present: '#35c27a', late: '#f0b232', absent: '#ef5a4c', excused: '#8fa3c7' }
  const ring = (() => {
    const total = Math.max(1, roster.length)
    let at = 0
    const stops = STATUSES.filter(([s]) => count(s) > 0).map(([s]) => {
      const from = at
      at += (count(s) / total) * 360
      return `${RING[s]} ${from}deg ${at}deg`
    })
    return `conic-gradient(${[...stops, `rgba(255,255,255,.16) ${at}deg 360deg`].join(', ')})`
  })()

  const mark = (personIds: string[], status: AttendanceStatus | null) => {
    if (!session) return
    update((d) => {
      for (const personId of personIds) {
        const id = `att-${session.id}-${personId}`
        d.checkins = d.checkins.filter((c) => c.id !== id)
        if (status) d.checkins.push({ id, sessionId: session.id, kind, eventName: session.title, date: session.date, personId, status })
      }
    })
  }

  const visible = roster.filter(p => (!remaining || !marks.has(p.id)) &&
    (fullName(p) + ' ' + (partOf(p) || '')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  return (
    <>
      <Header title={t('Attendance')}>
        {fromPlan && <a className="btn" href={`#/services/${sessionId}`}>← {t('Back to the service')}</a>}
        <div className="seg" role="tablist">
          {(['rehearsal', 'service'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => (setKind(k), setPicked(''), setRemaining(false), setQuery(''))}>
              {k === 'rehearsal' ? t('Rehearsals') : t('Services')}
            </button>
          ))}
        </div>
      </Header>

      {!session ? (
        <div className="card">
          <Empty>
            {kind === 'rehearsal' ? (
              <>{t('No rehearsals on the')} <a href="#/calendar">{t('calendar')}</a> {t('yet.')}</>
            ) : (
              <>{t('No')} <a href="#/services">{t('services')}</a> {t('planned yet.')}</>
            )}
          </Empty>
        </div>
      ) : (
        <>
          <div className="row att-pick" style={{ marginBottom: '1rem' }}>
            <button className="att-step" aria-label={t('Earlier one')} title={t('Earlier one')} disabled={at >= choices.length - 1} onClick={() => step(1)}>‹</button>
            <select className="grow" value={session.id} onChange={(e) => { setPicked(e.target.value); setRemaining(false); setQuery('') }} aria-label={t('Which one')}>
              {choices.map((s) => (
                <option key={s.id} value={s.id}>
                  {fmtDate(s.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {s.title}
                  {s.time ? ` · ${fmtTime(s.time)}` : ''}
                </option>
              ))}
            </select>
            <button className="att-step" aria-label={t('Later one')} title={t('Later one')} disabled={at <= 0} onClick={() => step(-1)}>›</button>
            {roster.length > 0 && !query.trim() && admin && expected.some((p) => !marks.has(p.id)) && <button className="primary admin-only" onClick={() => mark(expected.filter((p) => !marks.has(p.id)).map((p) => p.id), 'present')}>
              {roleOf.size ? t('Mark the scheduled on time') : t('Mark the rest on time')}
            </button>}
          </div>

          {roster.length > 0 && (
            <div className="att-summary team-band">
              <div className="att-big">
                {/* A ring that fills, one colour per answer, as the roll is taken. */}
                <span className="att-ring" style={{ background: ring }} role="img" aria-label={`${here}/${expected.length}`}>
                  <span><b>{here}</b><small>/{expected.length}</small></span>
                </span>
              </div>
              <div className="grow">
                <span className="eyebrow">{session.date === today() ? t('Today') : fmtDate(session.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {t('on time or late')}</span>
                <strong className="att-title">{session.title}</strong>
                <div className="facts">
                  {STATUSES.filter(([s]) => count(s) > 0).map(([s, label]) => (
                    <span key={s} className={`att-${s}`}>
                      {count(s)} {t(label).toLowerCase()}
                    </span>
                  ))}
                  <span>{unmarked ? t('{n} not marked', { n: unmarked }) : t('All marked')}</span>
                </div>
                {session.date > today() && marks.size === 0 && <p className="muted small att-future">{t('This one has not happened yet.')}</p>}
                {admin && marks.size > 0 && (
                  <button className="ghost sm att-clear" onClick={() => confirm(t('Clear every mark for this one?')) && mark(roster.map((p) => p.id), null)}>
                    {t('Clear all marks')}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="card attendance">
            {roster.length > 0 && <div className="row roster-tools">
              <input type="search" className="grow" aria-label={t('Name or section')} placeholder={t('Name or section')} value={query} onChange={e => setQuery(e.target.value)} />
              <button aria-pressed={remaining} onClick={() => setRemaining(!remaining)}>{t('Unmarked only')}</button>
            </div>}
            {roster.length === 0 ? (
              <Empty>
                {t('Add your choir members in')} <a href="#/people">{t('People')}</a>
                {t(' first.')}
              </Empty>
            ) : (
              <ul className="items sheet">
                {!visible.length && <li>{t('No matches.')}</li>}
                {visible.map((p, i) => {
                  const h = history.get(p.id)
                  // On a service, the scheduled people come first under their own heading.
                  const head = roleOf.size > 0 && (i === 0 || roleOf.has(visible[i - 1].id) !== roleOf.has(p.id))
                    ? roleOf.has(p.id) ? t('Scheduled') : t('Everyone else')
                    : !roleOf.size && groups.length > 0 && !query.trim() && (i === 0 || groupName(visible[i - 1].id) !== groupName(p.id)) ? groupName(p.id) : ''
                  const sub = [roleOf.size ? roleOf.get(p.id) ?? t('Not scheduled') : groups.length ? (query.trim() ? groupName(p.id) : '') : partOf(p), h && h.n > 1 && t('Here {n} of {m} times', { n: h.here, m: h.n })].filter(Boolean).join(' · ')
                  return (
                  <Fragment key={p.id}>
                  {head && <li className="att-head">{head}</li>}
                  <li className={`att-row${roleOf.size && !roleOf.has(p.id) ? ' extra' : ''}${marks.has(p.id) ? ' marked' : ''}`}>
                    <Avatar name={fullName(p)} photo={p.photo} />
                    <div className="grow">
                      <strong>{fullName(p)}</strong>
                      {sub && <div className="muted small">{sub}</div>}
                    </div>
                    <select className="attendance-select" disabled={!admin} aria-label={t('Attendance for {name}', { name: fullName(p) })}
                      value={marks.get(p.id) ?? ''} onChange={e => mark([p.id], (e.target.value || null) as AttendanceStatus | null)}>
                      <option value="">{t('Unmarked')}</option>
                      {STATUSES.map(([s, label]) => <option key={s} value={s}>{t(label)}</option>)}
                    </select>
                    <div className="seg small"  role="radiogroup" aria-label={t('Attendance for {name}', { name: fullName(p) })}>
                      {STATUSES.map(([s, label]) => (
                        <button
                          key={s}
                          role="radio"
                          aria-checked={marks.get(p.id) === s}
                          className={marks.get(p.id) === s ? `on att-${s}` : ''}
                          disabled={!admin}
                          title={t(label)}
                          // Tapping the chosen one again clears it.
                          onClick={() => mark([p.id], marks.get(p.id) === s ? null : s)}
                        >
                          <span className="long">{t(label)}</span>
                          <span className="short">{t(label)[0]}</span>
                        </button>
                      ))}
                    </div>
                  </li>
                  </Fragment>
                  )
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </>
  )
}
