import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { update, useDB } from '../store'
import type { AttendanceStatus, CheckIn } from '../types'
import { Avatar, Empty, Header, byName, fmtDate, fmtTime, fullName, partOf, today } from '../ui'

const STATUSES: [AttendanceStatus, string][] = [
  ['present', 'Present'],
  ['late', 'Late'],
  ['absent', 'Absent'],
  ['excused', 'Excused'],
]

/** Attendance sheet: pick a rehearsal or a service, then mark each member. */
export default function Attendance() {
  const db = useDB()
  const admin = useIsAdmin()
  const [kind, setKind] = useState<CheckIn['kind']>('rehearsal')
  const [picked, setPicked] = useState('')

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

  const marks = new Map(db.checkins.filter((c) => c.sessionId === session?.id).map((c) => [c.personId, c.status]))
  const order = (v?: string) => (['Soprano', 'Alto', 'Tenor', 'Bass'].indexOf(v ?? '') + 5) % 5
  const roster = db.people.filter((p) => p.status === 'member' || marks.has(p.id)).sort((a, b) => order(a.voice) - order(b.voice) || byName(a, b))
  const count = (s: AttendanceStatus) => roster.filter((p) => marks.get(p.id) === s).length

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

  return (
    <>
      <Header title={t('Attendance')}>
        <div className="seg" role="tablist">
          {(['rehearsal', 'service'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => (setKind(k), setPicked(''))}>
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
          <div className="row" style={{ marginBottom: '1rem' }}>
            <select className="grow" value={session.id} onChange={(e) => setPicked(e.target.value)} aria-label={t('Which one')}>
              {choices.map((s) => (
                <option key={s.id} value={s.id}>
                  {fmtDate(s.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {s.title}
                  {s.time ? ` · ${fmtTime(s.time)}` : ''}
                </option>
              ))}
            </select>
            {roster.length > 0 && <button className="primary admin-only" onClick={() => mark(roster.filter((p) => !marks.has(p.id)).map((p) => p.id), 'present')}>
              {t('Mark the rest present')}
            </button>}
          </div>

          {roster.length > 0 && <div className="facts" style={{ marginTop: 0 }}>
            {STATUSES.map(([s, label]) => (
              <span key={s} className={`att-${s}`}>
                {count(s)} {t(label).toLowerCase()}
              </span>
            ))}
            <span>{roster.length - marks.size > 0 ? t('{n} not marked', { n: roster.filter((p) => !marks.has(p.id)).length }) : t('All marked')}</span>
          </div>}

          <div className="card">
            {roster.length === 0 ? (
              <Empty>
                {t('Add your choir members in')} <a href="#/people">{t('People')}</a>
                {t(' first.')}
              </Empty>
            ) : (
              <ul className="items sheet">
                {roster.map((p) => (
                  <li key={p.id}>
                    <Avatar name={fullName(p)} />
                    <div className="grow">
                      {fullName(p)}
                      {partOf(p) && <div className="muted small">{partOf(p)}</div>}
                    </div>
                    <div className="seg small" role="radiogroup" aria-label={t('Attendance for {name}', { name: fullName(p) })}>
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
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </>
  )
}
