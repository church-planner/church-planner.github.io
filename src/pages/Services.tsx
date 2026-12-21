import { useState } from 'react'
import { locale, t } from '../i18n'
import { remove, save, uid, update, useDB } from '../store'
import type { Plan, Team } from '../types'
import { Empty, Field, Header, Modal, fmtTime, formData, today } from '../ui'

function PlanList({ plans }: { plans: Plan[] }) {
  return (
    <div className="card rows">
      {plans.map((p) => {
        const d = new Date(p.date + 'T00:00')
        const pending = p.assignments.filter((a) => a.status === 'pending').length
        return (
          <a key={p.id} className="plan-row" href={`#/services/${p.id}`}>
            <span className="date-tile">
              <small>{d.toLocaleDateString(locale(), { month: 'short' })}</small>
              <strong>{d.getDate()}</strong>
            </span>
            <span className="grow">
              <strong>{p.title}</strong>
              <span className="muted small">
                {d.toLocaleDateString(locale(), { weekday: 'long' })} · {p.time ? fmtTime(p.time) : t('Time to be confirmed')}
              </span>
            </span>
            {pending > 0 ? (
              <span className="badge pending">{t('{n} pending', { n: pending })}</span>
            ) : (
              p.assignments.length > 0 && <span className="muted small">{t('{n} serving', { n: p.assignments.length })}</span>
            )}
          </a>
        )
      })}
    </div>
  )
}

export default function Services() {
  const db = useDB()
  const [adding, setAdding] = useState(false)
  const [team, setTeam] = useState<Team | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const isNewTeam = team ? !db.teams.some((t) => t.id === team.id) : false

  const sorted = [...db.plans].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const upcoming = sorted.filter((p) => p.date >= today())
  const past = sorted.filter((p) => p.date < today()).reverse()

  return (
    <>
      <Header title={t('Services')}>
        <button className="primary admin-only" onClick={() => setAdding(true)}>
          {t('New plan')}
        </button>
      </Header>

      <div className="stack">
        <section>
          <h2>{t('Upcoming')}</h2>
          {upcoming.length ? (
            <PlanList plans={showAll ? upcoming : upcoming.slice(0, 6)} />
          ) : (
            <div className="card">
              <Empty>{t('No upcoming services.')}</Empty>
            </div>
          )}
          {upcoming.length > 6 && (
            <button className="ghost" style={{ marginTop: '.5rem' }} onClick={() => setShowAll(!showAll)}>
              {showAll ? t('Show fewer') : t('Show all {n}', { n: upcoming.length })}
            </button>
          )}
        </section>

        {past.length > 0 && (
          <section>
            <button className="ghost" onClick={() => setShowPast(!showPast)}>
              {showPast ? t('Hide past services') : t('Past services ({n})', { n: past.length })}
            </button>
            {showPast && <PlanList plans={past} />}
          </section>
        )}

        <section>
          <div className="spread" style={{ marginBottom: '.75rem' }}>
            <h2 style={{ margin: 0 }}>{t('Teams')}</h2>
            <button className="admin-only" onClick={() => setTeam({ id: uid(), name: '', positions: [] })}>
              {t('Add team')}
            </button>
          </div>
          <div className="card table-wrap">
            {db.teams.length === 0 ? (
              <Empty>{t('No teams yet.')}</Empty>
            ) : (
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
            )}
          </div>
        </section>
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
