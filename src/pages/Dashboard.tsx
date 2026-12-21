import { useIsAdmin } from '../auth'
import { useCotisationTotals } from '../cotisations'
import { useDB } from '../store'
import type { Plan } from '../types'
import { Birthdays, Respond, useMe } from './Mine'
import { SongLink, fmtDate, fmtTime, money, today } from '../ui'

const shortDate = (d: string) => fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' })
const byStart = (a: Plan, b: Plan) => (a.date + a.time).localeCompare(b.date + b.time)

/**
 * Home answers, in order: am I singing, when do I arrive, what are we singing, when is rehearsal.
 * Administrators get the same card plus what needs their attention.
 */
export default function Dashboard() {
  const db = useDB()
  const admin = useIsAdmin()
  const me = useMe()
  const now = today()

  const upcoming = db.plans.filter((p) => p.date >= now).sort(byStart)
  // Everything I am on, soonest first; the main card shows the first one I have not declined.
  const mine = me ? upcoming.flatMap((plan) => plan.assignments.filter((a) => a.personId === me.id).map((a) => ({ plan, a }))) : []
  const next = mine.find((m) => m.a.status !== 'declined') ?? mine[0]
  const plan = next?.plan ?? upcoming[0]
  const later = mine.filter((m) => m !== next).slice(0, 4)

  const rehearsal = db.events
    .filter((e) => e.date >= now && /rehears|répét|repet/i.test(e.title))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0]
  const songs = (plan?.items ?? []).filter((i) => i.type === 'song')

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <>
      <div className="card hero" style={{ marginBottom: '1.1rem' }}>
        <div className="muted small">{fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <h1>
          {greeting}
          {me?.firstName ? `, ${me.firstName}` : ''}
        </h1>
      </div>

      <div className="two-col">
        <div className="stack">
          <div className="card">
            <div className="label">{next ? 'Your next service' : 'Next service'}</div>
            {plan ? (
              <>
                <a className="next-title" href={`#/services/${plan.id}`}>
                  {plan.title}
                </a>
                <div className="facts">
                  <span>{shortDate(plan.date)}</span>
                  <span>{plan.time ? fmtTime(plan.time) : 'Time to be confirmed'}</span>
                </div>
                {next ? (
                  <>
                    <dl className="kv">
                      <dt>Your role</dt>
                      <dd>{next.a.position || me?.voice || 'To be confirmed'}</dd>
                      {plan.callTime && (
                        <>
                          <dt>Arrive by</dt>
                          <dd className="call">{fmtTime(plan.callTime)}</dd>
                        </>
                      )}
                    </dl>
                    <Respond plan={plan} a={next.a} />
                  </>
                ) : (
                  <>
                    {plan.callTime && (
                      <dl className="kv">
                        <dt>Call time</dt>
                        <dd className="call">{fmtTime(plan.callTime)}</dd>
                      </dl>
                    )}
                    <p className="muted small">You are not scheduled for this one.</p>
                  </>
                )}
              </>
            ) : (
              <p className="muted">Nothing planned yet.</p>
            )}
          </div>

          {songs.length > 0 && (
            <div className="card">
              <div className="label">Songs to prepare</div>
              <ol className="items songs">
                {songs.map((item, i) => {
                  const song = db.songs.find((s) => s.id === item.songId)
                  return (
                    <li key={item.id}>
                      <span className="num">{String(i + 1).padStart(2, '0')}</span>
                      <div className="grow">
                        {item.title}
                        {(song?.lead || song?.notes) && (
                          <div className="muted small">{[song.lead && `Lead: ${song.lead}`, song.notes].filter(Boolean).join(' · ')}</div>
                        )}
                      </div>
                      {song?.key && <span className="key">{song.key}</span>}
                      <SongLink url={song?.link} />
                    </li>
                  )
                })}
              </ol>
            </div>
          )}

          {later.length > 0 && (
            <div className="card">
              <div className="label">After that</div>
              <ul className="items">
                {later.map(({ plan: p, a }) => (
                  <li key={a.id} className="wrap">
                    <div className="grow">
                      <a href={`#/services/${p.id}`}>
                        <strong>{p.title}</strong>
                      </a>
                      <div className="muted small">
                        {shortDate(p.date)}, {fmtTime(p.callTime || p.time) || 'time to be confirmed'} · {a.position}
                      </div>
                    </div>
                    <Respond plan={p} a={a} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="stack">
          {admin && <Attention plans={upcoming} />}

          <div className="card">
            <div className="label">Next rehearsal</div>
            {rehearsal ? (
              <div className="spread">
                <strong>{shortDate(rehearsal.date)}</strong>
                <span className="muted">{fmtTime(rehearsal.start)}</span>
              </div>
            ) : (
              <p className="muted">None on the calendar.</p>
            )}
          </div>

          {admin ? (
            <>
              <div className="card">
                <div className="label">Quick actions</div>
                <div className="quick">
                  <a className="btn" href="#/services">
                    Plan a service
                  </a>
                  <a className="btn" href="#/checkins">
                    Take attendance
                  </a>
                  <a className="btn" href="#/songs">
                    Add a song
                  </a>
                  <a className="btn" href="#/finance">
                    Record cotisations
                  </a>
                </div>
              </div>
              <a className="card glance-one" href="#/finance">
                <span className="label" style={{ margin: 0 }}>
                  Cotisations this month
                </span>
                <strong>
                  {money(
                    db.donations.filter((d) => d.date.startsWith(now.slice(0, 7))).reduce((s, d) => s + d.amount, 0),
                    db.currency,
                  )}
                </strong>
              </a>
            </>
          ) : (
            <MonthTotal month={now.slice(0, 7)} currency={db.currency} />
          )}

          <Birthdays />
        </div>
      </div>
    </>
  )
}

/** What an administrator should deal with first, nearest service first. */
function Attention({ plans }: { plans: Plan[] }) {
  const db = useDB()
  const soon = new Date()
  soon.setDate(soon.getDate() + 14)
  const limit = soon.toISOString().slice(0, 10)

  const lines: { key: string; tone: 'red' | 'amber'; text: string; href: string }[] = []
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`
  for (const p of plans) {
    if (p.date > limit) break
    const when = fmtDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' })
    const count = (s: string) => p.assignments.filter((a) => a.status === s).length
    const href = `#/services/${p.id}`
    if (count('declined')) lines.push({ key: p.id + 'd', tone: 'red', text: `${n(count('declined'), 'person', 'people')} declined · ${p.title}, ${when}`, href })
    if (count('pending')) lines.push({ key: p.id + 'p', tone: 'amber', text: `${n(count('pending'), 'person has', 'people have')} not answered · ${p.title}, ${when}`, href })
    if (!p.assignments.length) lines.push({ key: p.id + 'e', tone: 'amber', text: `No one scheduled · ${p.title}, ${when}`, href: href + '/edit' })
    else if (!p.items.some((i) => i.type === 'song')) lines.push({ key: p.id + 's', tone: 'amber', text: `No songs chosen · ${p.title}, ${when}`, href: href + '/edit' })
  }
  const nextPlan = plans[0]
  const confirmed = nextPlan?.assignments.filter((a) => a.status === 'confirmed').length ?? 0
  const pending = nextPlan?.assignments.filter((a) => a.status === 'pending').length ?? 0

  return (
    <div className="card">
      <div className="glance" style={{ padding: '0 0 .9rem' }}>
        <a href="#/people">
          <strong>{db.people.filter((p) => p.status === 'member').length}</strong>
          <span>Members</span>
        </a>
        <a href={nextPlan ? `#/services/${nextPlan.id}` : '#/services'}>
          <strong>{confirmed}</strong>
          <span>Confirmed</span>
        </a>
        <a href={nextPlan ? `#/services/${nextPlan.id}` : '#/services'}>
          <strong>{pending}</strong>
          <span>Pending</span>
        </a>
      </div>
      <div className="label">Needs your attention</div>
      {lines.length === 0 ? (
        <p className="muted">All clear for the next two weeks.</p>
      ) : (
        <ul className="attention">
          {lines.slice(0, 6).map((l) => (
            <li key={l.key}>
              <a href={l.href}>
                <i className={l.tone} />
                {l.text}
              </a>
            </li>
          ))}
          {lines.length > 6 && <li className="muted small">and {lines.length - 6} more</li>}
        </ul>
      )}
    </div>
  )
}

function MonthTotal({ month, currency }: { month: string; currency: string }) {
  const { state, months } = useCotisationTotals()
  if (state !== 'ready') return null
  return (
    <a className="card glance-one" href="#/finance">
      <span className="label" style={{ margin: 0 }}>
        Cotisations this month
      </span>
      <strong>{money(months.get(month) ?? 0, currency)}</strong>
    </a>
  )
}
