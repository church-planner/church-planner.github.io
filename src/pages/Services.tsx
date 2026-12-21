import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { locale, t } from '../i18n'
import { daysUntil, groupPlans, planSummary, takePlans, type PlanGroup } from '../logic/services'
import { remove, save, uid, update, useDB } from '../store'
import type { Assignment, Plan, Team } from '../types'
import { Empty, Field, Header, Modal, fmtTime, formData, today } from '../ui'
import { useMe } from './Mine'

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

const mineOn = (p: Plan, meId?: string): Assignment | undefined => (meId ? p.assignments.find((a) => a.personId === meId && a.status !== 'declined') : undefined)

function Row({ p, meId, admin }: { p: Plan; meId?: string; admin: boolean }) {
  const d = new Date(p.date + 'T00:00')
  const s = planSummary(p)
  const mine = mineOn(p, meId)
  return (
    <a className={`plan-row svc-row${mine ? ' mine' : ''}`} href={`#/services/${p.id}`}>
      <span className="date-tile">
        <small>{d.toLocaleDateString(locale(), { month: 'short' })}</small>
        <strong>{d.getDate()}</strong>
      </span>
      <span className="grow">
        <strong>{p.title}</strong>
        <span className="muted small">
          {d.toLocaleDateString(locale(), { weekday: 'long' })} · {p.time ? fmtTime(p.time) : t('Time to be confirmed')}
          {mine && mine.status !== 'pending' ? ` · ${t('You: {role}', { role: mine.position })}` : ''}
        </span>
      </span>
      <span className="svc-side">
      {mine?.status === 'pending' && <span className="badge pending">{t('Answer needed')}</span>}
      <span className="staffing">
        {s.total > 0 ? (
          <>
            <Meter s={s} />
            <small>{t('{a} of {b} confirmed', { a: s.confirmed, b: s.total })}</small>
          </>
        ) : (
          admin && <small className="warn">{t('No one scheduled')}</small>
        )}
      </span>
      </span>
    </a>
  )
}

function Groups({ groups, meId, admin }: { groups: PlanGroup[]; meId?: string; admin: boolean }) {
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
            <Row key={p.id} p={p} meId={meId} admin={admin} />
          ))}
        </div>
      ))}
    </>
  )
}

/** The very next service, large, with where it stands. */
function NextUp({ p, meId, admin }: { p: Plan; meId?: string; admin: boolean }) {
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
          {p.callTime ? ` · ${t('Call time {time}', { time: fmtTime(p.callTime) })}` : ''}
        </span>
        <span className="facts-line">
          {mine && <span className="fact you">{mine.status === 'pending' ? t('Answer needed') : t('You: {role}', { role: mine.position })}</span>}
          {s.confirmed > 0 && <span className="fact ok">{t('{n} confirmed', { n: s.confirmed })}</span>}
          {s.pending > 0 && <span className="fact wait">{t('{n} waiting', { n: s.pending })}</span>}
          {s.declined > 0 && <span className="fact bad">{t('{n} declined', { n: s.declined })}</span>}
          {s.total === 0 && admin && <span className="fact wait">{t('No one scheduled')}</span>}
          <span className={`fact${s.songs || !admin ? '' : ' wait'}`}>{s.songs ? t('{n} songs', { n: s.songs }) : t('No songs yet')}</span>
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
  const meId = useMe()?.id
  const [adding, setAdding] = useState(false)
  const [team, setTeam] = useState<Team | null>(null)
  const [view, setView] = useState<'upcoming' | 'mine' | 'past'>('upcoming')
  const [showAll, setShowAll] = useState(false)
  const isNewTeam = team ? !db.teams.some((t) => t.id === team.id) : false

  const sorted = [...db.plans].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const upcoming = sorted.filter((p) => p.date >= today())
  const past = sorted.filter((p) => p.date < today()).reverse()
  const mine = upcoming.filter((p) => mineOn(p, meId))

  // The next service gets its own card on the Upcoming view; the list carries on from the one after.
  const next = view === 'upcoming' ? upcoming[0] : undefined
  const list = view === 'upcoming' ? upcoming.slice(1) : view === 'mine' ? mine : past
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
            {t('Mine only')}
            {mine.length > 0 && <span className="count">{mine.length}</span>}
          </button>
          <button className={view === 'past' ? 'on' : ''} onClick={() => pick('past')}>
            {t('Past')}
          </button>
        </div>
      </div>

      {next && <NextUp p={next} meId={meId} admin={admin} />}

      <div className="stack">
        {list.length > 0 ? (
          <Groups groups={showAll ? groups : takePlans(groups, FIRST)} meId={meId} admin={admin} />
        ) : (
          !next && (
            <div className="card">
              <Empty>
                {view === 'mine' ? t('You are not scheduled on any upcoming service.') : view === 'past' ? t('No past services.') : t('No upcoming services.')}
              </Empty>
            </div>
          )
        )}
        {list.length > FIRST && (
          <button className="ghost on-photo" onClick={() => setShowAll(!showAll)}>
            {showAll ? t('Show fewer') : t('Show all {n}', { n: list.length })}
          </button>
        )}

        <details className="card teams-fold">
          <summary>
            <strong>{t('Teams and positions')}</strong>
            <span className="muted small">{db.teams.map((x) => x.name).join(' · ') || t('No teams yet.')}</span>
          </summary>
          {db.teams.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Team')}</th>
                    <th>{t('Positions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {db.teams.map((t) => (
                    <tr key={t.id} className="click" onClick={() => setTeam(t)}>
                      <td>
                        <strong>{t.name}</strong>
                      </td>
                      <td>{t.positions.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button className="admin-only" style={{ margin: '.8rem 1rem 1rem' }} onClick={() => setTeam({ id: uid(), name: '', positions: [] })}>
            {t('Add team')}
          </button>
        </details>
      </div>

      {adding && (
        <Modal title={t('New service plan')} onClose={() => setAdding(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              const id = uid()
              save('plans', { id, date: f.date, time: f.time, endTime: f.endTime, callTime: f.callTime, title: f.title, series: f.series, items: [], assignments: [] })
              location.hash = `#/services/${id}/edit`
            }}
          >
            <div className="full">
              <Field label={t('Title')}>
                <input name="title" defaultValue={t('Sunday Worship')} required autoFocus />
              </Field>
            </div>
            <Field label={t('Date')}>
              <input name="date" type="date" defaultValue={today()} required />
            </Field>
            <Field label={t('Starts (leave empty if not decided)')}>
              <input name="time" type="time" defaultValue="09:00" />
            </Field>
            <Field label={t('Ends (optional)')}>
              <input name="endTime" type="time" />
            </Field>
            <Field label={t('Call time for the team (optional)')}>
              <input name="callTime" type="time" />
            </Field>
            <div className="full">
              <Field label={t('Series (optional)')}>
                <input name="series" />
              </Field>
            </div>
            <div className="form-actions">
              <span />
              <button className="primary">{t('Create plan')}</button>
            </div>
          </form>
        </Modal>
      )}

      {team && (
        <Modal title={isNewTeam ? t('Add team') : t('Edit team')} onClose={() => setTeam(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              const positions = f.positions.split(',').map((s) => s.trim()).filter(Boolean)
              save('teams', { ...team, name: f.name, positions })
              setTeam(null)
            }}
          >
            <div className="full">
              <Field label={t('Team name')}>
                <input name="name" defaultValue={team.name} required autoFocus />
              </Field>
            </div>
            <div className="full">
              <Field label={t('Positions (separate with commas)')}>
                <input name="positions" defaultValue={team.positions.join(', ')} placeholder={t('Leader, Vocals, Keys')} />
              </Field>
            </div>
            <div className="form-actions">
              {isNewTeam ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (confirm(t('Delete the {name} team? Its scheduled assignments are removed from all plans.', { name: team.name }))) {
                      update((d) => d.plans.forEach((p) => (p.assignments = p.assignments.filter((a) => a.teamId !== team.id))))
                      remove('teams', team.id)
                      setTeam(null)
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
