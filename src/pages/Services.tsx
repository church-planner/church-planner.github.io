import { Readiness, Receipts, useReceipts } from './Readiness'
import TimingWarning from './TimingWarning'
import { RotationPreview } from './Rotation'
import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { locale, t } from '../i18n'
import { daysUntil, groupPlans, planSummary, serviceTiming, takePlans, type PlanGroup } from '../logic/services'
import { openSpots, optionalRoles, roster } from '../logic/roster'
import { remove, save, uid, update, useDB } from '../store'
import type { Assignment, Plan, Team } from '../types'
import { Empty, Field, Header, Modal, fmtTime, formData, fullName, today } from '../ui'
import { Availability, MySchedule, useMe } from './Mine'
import NewPlan from './NewPlan'
import TeamEditor from './TeamEditor'

type Summary = ReturnType<typeof planSummary>

/** A thin bar: green for confirmed, amber for waiting, red for declined. */
function Meter({ s }: { s: Summary }) {
  return (
    <span className="staff-meter" aria-hidden="true">
      {s.confirmed > 0 && <i className="ok" style={{ flexGrow: s.confirmed }} />}
      {s.pending > 0 && <i className="wait" style={{ flexGrow: s.pending }} />}
      {s.declined > 0 && <i className="bad" style={{ flexGrow: s.declined }} />}
    </span>
  )
}

function mineOn(p: Plan, meId?: string): Assignment | undefined {
  if (!meId) return
  const roles = p.assignments.filter(a => a.personId === meId && a.status !== 'declined')
  if (roles.length < 2) return roles[0]
  return { ...(roles.find(a => a.status === 'pending') ?? roles[0]), position: roles.map(a => a.position).join(' + ') }
}

/** Over once its end has passed; a service with no end is taken to last two hours. */
const isOver = (p: Plan, day: string, now: string) => {
  if (p.date !== day) return p.date < day
  if (!p.time) return false
  // Ends after midnight (a crossover service): it is not over on its own day.
  if (p.endTime && p.endTime <= p.time) return false
  const end = p.endTime && p.endTime > p.time ? p.endTime : `${String(Math.min(23, Number(p.time.slice(0, 2)) + 2)).padStart(2, '0')}:${p.time.slice(3, 5)}`
  return now >= end
}

function Row({ p, meId, admin, teams, past }: { p: Plan; meId?: string; admin: boolean; teams: Team[]; past: boolean }) {
  const d = new Date(p.date + 'T00:00')
  const s = planSummary(p)
  const mine = mineOn(p, meId)
  const open = admin && !past ? openSpots(roster(p, teams)) : 0
  const days = daysUntil(p.date, today())
  const day = days === 0 ? t('Today') : days === 1 ? t('Tomorrow') : d.toLocaleDateString(locale(), { weekday: 'long' })
  return (
    <a className={`plan-row svc-row${mine ? ' mine' : ''}`} href={`#/services/${p.id}`}>
      <span className="date-tile">
        <small>{d.toLocaleDateString(locale(), { month: 'short' })}</small>
        <strong>{d.getDate()}</strong>
      </span>
      <span className="grow">
        <strong>{p.title}</strong>
        <span className="muted small">
          {day} · {p.time ? fmtTime(p.time) : t('Time to be confirmed')}
          {mine ? ` · ${t('You: {role}', { role: mine.position })}` : ''}
          {mine?.status === 'pending' && <b className="answer-due">{t('Answer needed')}</b>}
          {!admin && mine && p.callTime && ` · ${t('Meeting time {time}', { time: fmtTime(p.callTime) })}`}
        </span>
      </span>
      <span className="svc-side">
      {admin && !past && <Readiness plan={p} open={open} brief />}
      {s.total > 0 && (
        <span className="staffing" title={t('{a} of {b} confirmed', { a: s.confirmed, b: s.total })}>
          <Meter s={s} />
          <small aria-label={t('{a} of {b} confirmed', { a: s.confirmed, b: s.total })}>{s.confirmed}/{s.total}</small>
        </span>
      )}
      </span>
    </a>
  )
}

function Groups({ groups, meId, admin, teams, past }: { groups: PlanGroup[]; meId?: string; admin: boolean; teams: Team[]; past: boolean }) {
  return (
    <>
      {groups.map((g) => (
        <div key={g.key} className="card svc-group">
          <div className="svc-head">
            {g.kind === 'this-week'
              ? t('This week')
              : g.kind === 'next-week'
                ? t('Next week')
                : new Date(g.key + '-01T00:00').toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}
          </div>
          {g.plans.map((p) => (
            <Row key={p.id} p={p} meId={meId} admin={admin} teams={teams} past={past} />
          ))}
        </div>
      ))}
    </>
  )
}

/** The very next service, large, with where it stands. */
function NextUp({ p, meId, admin, teams }: { p: Plan; meId?: string; admin: boolean; teams: Team[] }) {
  const open = admin ? openSpots(roster(p, teams)) : 0
  const d = new Date(p.date + 'T00:00')
  const s = planSummary(p)
  const mine = mineOn(p, meId)
  const days = daysUntil(p.date, today())
  const when = days === 0 ? t('Today') : days === 1 ? t('Tomorrow') : t('In {n} days', { n: days })
  return (
    <div className="card next-up">
      <span className="next-date">
        <small>{d.toLocaleDateString(locale(), { month: 'short' })}</small>
        <strong>{d.getDate()}</strong>
        <em>{d.toLocaleDateString(locale(), { weekday: 'long' })}</em>
      </span>
      <div className="grow">
        <span className="eyebrow">
          {t('Next service')} · {when}
        </span>
        <h2>{p.title}</h2>
        <span className="muted">
          {p.time ? fmtTime(p.time) : t('Time to be confirmed')}
          {p.callTime ? ` · ${t('Meeting time {time}', { time: fmtTime(p.callTime) })}` : ''}
        </span>
        <span className="facts-line">
          {mine && <span className="fact you">{mine.status === 'pending' ? t('Answer needed') : t('You: {role}', { role: mine.position })}</span>}
          {admin && s.confirmed > 0 && <span className="fact ok">{t('{n} confirmed', { n: s.confirmed })}</span>}
          {admin && s.pending > 0 && <span className="fact wait">{t('{n} waiting', { n: s.pending })}</span>}
          {admin && s.declined > 0 && <span className="fact bad">{t('{n} declined', { n: s.declined })}</span>}
          {open > 0 && s.total > 0 && <span className="fact wait">{t('{n} open', {n:open})}</span>}
          {admin && <Readiness plan={p} open={open}/>}
          {admin && <TimingWarning timing={serviceTiming(p)} />}
          {s.total === 0 && admin && <span className="fact wait">{t('No one scheduled')}</span>}
          {(!admin || !s.songs) && <span className={`fact${s.songs || !admin ? '' : ' wait'}`}>{s.songs ? t('{n} songs', { n: s.songs }) : t('No songs yet')}</span>}
        </span>
      </div>
      <div className="next-actions">
        <a className="btn primary" href={`#/services/${p.id}`}>
          {t('Open')}
        </a>
        {admin && (
          <a className="btn" href={`#/services/${p.id}/edit`}>
            {t('Edit')}
          </a>
        )}
      </div>
    </div>
  )
}

const FIRST = 8

export default function Services() {
  const db = useDB()
  const admin = useIsAdmin()
  const receipts=useReceipts(admin)
  const meId = useMe()?.id
  const [adding, setAdding] = useState(false)
  const [team, setTeam] = useState<Team | null>(null)
  // A link elsewhere (Home) can ask for this page to open on My schedule.
  const [view, setView] = useState<'upcoming' | 'mine' | 'past'>(() => {
    const asked = sessionStorage.getItem('svc-view') === 'mine'
    sessionStorage.removeItem('svc-view')
    return asked ? 'mine' : 'upcoming'
  })
  const [showAll, setShowAll] = useState(false)
  const [kind, setKind] = useState('')
  const [fixing, setFixing] = useState(false)

  const now = new Date().toTimeString().slice(0, 5)
  // The kinds of service this church runs, for the filter: any title used more than once.
  const kinds = Object.entries(db.plans.reduce<Record<string, number>>((m, p) => ((m[p.title.trim()] = (m[p.title.trim()] ?? 0) + 1), m), {}))
    .filter(([name, n]) => name && n > 1).sort((a, b) => b[1] - a[1]).map(([name]) => name)
  const sorted = [...db.plans].filter((p) => !kind || p.title.trim() === kind).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const all = sorted.filter((p) => !isOver(p, today(), now))
  const past = sorted.filter((p) => isOver(p, today(), now)).reverse()
  // What an admin still has to sort out in the next three weeks: nobody scheduled, open spots, a decline, or no songs.
  const needsWork = (p: Plan) => {
    const s = planSummary(p)
    if (daysUntil(p.date, today()) > 21) return false
    const missingSong = p.items.some(i => i.type === 'song' && !i.songId)
    const away = p.assignments.some(a => a.status !== 'declined' &&
      db.people.find(x => x.id === a.personId)?.unavailable?.includes(p.date))
    return !s.total || s.pending>0 || !p.items.length || missingSong || p.items.some(i=>i.type==='song'&&(!db.songs.some(song=>song.id===i.songId)||(!i.leadId&&!db.songs.find(song=>song.id===i.songId)?.lead))) || away || !serviceTiming(p).duration || !!serviceTiming(p).difference || openSpots(roster(p, db.teams)) > 0
  }
  const toFix = admin ? all.filter(needsWork) : []
  const upcoming = fixing ? toFix : all
  const mine = all.filter((p) => mineOn(p, meId))

  // The next service gets its own card on the Upcoming view; the list carries on from the one after.
  const next = view === 'upcoming' && !fixing ? upcoming[0] : undefined
  const list = view === 'upcoming' ? (fixing ? upcoming : upcoming.slice(1)) : view === 'mine' ? mine : past
  const groups = groupPlans(list, today(), view !== 'past')
  const pick = (v: typeof view) => {
    setView(v)
    setShowAll(false)
  }

  return (
    <>
      <Header title={t('Services')}>
        <button className="primary admin-only" onClick={() => setAdding(true)}>
          {t('New plan')}
        </button>
      </Header>

      <div className="svc-tools">
        <div className="seg">
          <button className={view === 'upcoming' ? 'on' : ''} onClick={() => pick('upcoming')}>
            {t('Upcoming')}
          </button>
          <button className={view === 'mine' ? 'on' : ''} onClick={() => pick('mine')}>
            {t('My schedule')}
            {mine.length > 0 && <span className="count">{mine.length}</span>}
          </button>
          <button className={view === 'past' ? 'on' : ''} onClick={() => pick('past')}>
            {t('Past')}
          </button>
        </div>
        {(kinds.length > 1 || toFix.length > 0) && (
          <div className="svc-filters">
            {kinds.length > 1 && (
              <select value={kind} aria-label={t('Kind of service')} onChange={(e) => (setKind(e.target.value), setShowAll(false))}>
                <option value="">{t('All services')}</option>
                {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            )}
            {toFix.length > 0 && view === 'upcoming' && (
              <button className={fixing ? 'fix-chip on' : 'fix-chip'} aria-pressed={fixing} onClick={() => (setFixing(!fixing), setShowAll(false))}>
                {t('Needs work')}
                <span className="count">{toFix.length}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <Receipts.Provider value={receipts}>
      {next && <NextUp teams={db.teams} p={next} meId={meId} admin={admin} />}

      <div className="stack">
        {view === 'mine' ? (
          <>
            <MySchedule kind={kind} />
            <Availability />
          </>
        ) : list.length > 0 ? (
          <Groups groups={showAll ? groups : takePlans(groups, FIRST)} meId={meId} admin={admin} teams={db.teams} past={view === 'past'} />
        ) : (
          !next && (
            <div className="card">
              <Empty>
                {view === 'past' ? t('No past services.') : t('No upcoming services.')}
              </Empty>
            </div>
          )
        )}
        {view !== 'mine' && list.length > FIRST && (
          <button className="ghost on-photo" onClick={() => setShowAll(!showAll)}>
            {showAll ? t('Show fewer') : t('Show all {n}', { n: list.length })}
          </button>
        )}

        <details className="card teams-fold">
          <summary>
            <strong>{t('Teams and positions')}</strong>
            <span className="muted small">
              {db.teams.length ? t('{n} teams · {m} roles', { n: db.teams.length, m: db.teams.reduce((n, x) => n + x.positions.length, 0) }) : t('No teams yet.')}
            </span>
          </summary>
          <ul className="team-cards">
            {db.teams.map((x) => (
              <li key={x.id}>
                <div className="spread">
                  <strong>{x.name === 'Service' ? t('Service') : x.name}</strong>
                  <button className="sm admin-only" onClick={() => setTeam(x)}>{t('Edit')}</button>
                </div>
                {x.positions.length ? (
                  <span className="role-chips">
                    {x.positions.map((p) => (
                      <span key={p} className={optionalRoles(x).includes(p) ? 'fact sometimes' : 'fact'} title={optionalRoles(x).includes(p) ? t('Only when needed') : undefined}>
                        {x.name === 'Service' ? t(p) : p}
                        {db.people.some((who) => who.id === x.usual?.[p]) && <b> · {fullName(db.people.find((who) => who.id === x.usual?.[p]))}</b>}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="muted small">{t('No roles yet.')}</span>
                )}
              </li>
            ))}
          </ul>
          {db.teams.some((x) => optionalRoles(x).length) && <p className="muted small team-key">{t('Dashed roles are filled only when needed.')}</p>}
          <button className="admin-only" style={{ margin: '.2rem 1rem 1rem' }} onClick={() => setTeam({ id: uid(), name: '', positions: [] })}>
            + {t('Add team')}
          </button>
        </details>
        {admin && view === 'upcoming' && <RotationPreview />}
      </div>
      </Receipts.Provider>

      {adding && <NewPlan onClose={() => setAdding(false)} />}

      {team && <TeamEditor team={team} onClose={() => setTeam(null)} />}
    </>
  )
}
