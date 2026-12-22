import { useEffect, useRef, useState } from 'react'
import { Icon } from '../icons'
import { useIsAdmin } from '../auth'
import { useCotisationTotals } from '../cotisations'
import { useDB } from '../store'
import type { Plan } from '../types'
import { t } from '../i18n'
import { attentionLines } from '../logic/attention'
import { planSummary } from '../logic/services'
import { youtubeThumb } from '../logic/embed'
import { lyricsSearch, spotifyCover } from '../logic/song'
import { Announcements } from './Announcements'
import { NotificationPrompt } from './Notifications'
import { Availability, Birthdays, Respond, useMe } from './Mine'
import { SongLink, fmtDate, fmtTime, money, today } from '../ui'

/** A song's picture, or its place in the set when it has none. */
function Art({ song, n }: { song?: { cover?: string; link?: string }; n: number }) {
  const [broken, setBroken] = useState(false)
  const src = spotifyCover(song?.cover) ?? youtubeThumb(song?.link)
  return src && !broken
    ? <img className="track-art" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    : <span className="track-art num" aria-hidden="true">{n}</span>
}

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
  // Remembered on this device so the sign-in screen can greet people with the church's name.
  useEffect(() => { if (db.churchName) localStorage.setItem('cp-church-name', db.churchName) }, [db.churchName])

  const upcoming = db.plans.filter((p) => p.date >= now).sort(byStart)
  // Everything I am on, soonest first; the main card shows the first one I have not declined.
  const mine = me ? upcoming.flatMap((plan) => plan.assignments.filter((a) => a.personId === me.id).map((a) => ({ plan, a }))) : []
  const next = mine.find((m) => m.a.status !== 'declined') ?? mine[0]
  const plan = next?.plan ?? upcoming[0]
  const status = next?.a.status ?? 'unassigned'
  const arrival = (status === 'confirmed' || status === 'pending') && plan?.callTime
  const mainTime = arrival || plan?.time
  const others = mine.filter((m) => m !== next)
  // A phone shows less at once: the next service first, the rest one tap away.
  const phone = matchMedia('(max-width: 640px)').matches
  const later = others.slice(0, phone ? 2 : 3)

  const rehearsal = db.events
    .filter((e) => e.date >= now && /rehears|répét|repet/i.test(e.title))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0]
  // Songs are shown one service at a time, so a busy week never becomes one long mixed list.
  const [pick, setPick] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [more, setMore] = useState(false)
  const hasSongs = (p: Plan) => p.items.some((i) => i.type === 'song' && i.songId)
  const weekEnd = new Date((plan?.date ?? now) + 'T00:00')
  weekEnd.setDate(weekEnd.getDate() + 7)
  const withSongs = upcoming.filter((p) => hasSongs(p) && (p === plan || new Date(p.date + 'T00:00') < weekEnd)).slice(0, 6)
  const songPlan = withSongs.find((p) => p.id === pick) ?? (plan && hasSongs(plan) ? plan : withSongs[0])
  // Each song remembers the section it sits under in the order of service.
  let heading = ''
  const songs = (songPlan?.items ?? []).flatMap((i) => {
    if (i.type === 'header') heading = i.title
    return i.type === 'song' && i.songId ? [{ ...i, section: heading }] : []
  })
  // Slots in the order of service that are still waiting for a song.
  const unchosen = (songPlan?.items ?? []).filter((i) => i.type === 'song' && !i.songId).length
  const songDays = songPlan ? Math.round((new Date(songPlan.date + 'T00:00').getTime() - new Date(now + 'T00:00').getTime()) / 86400000) : 0
  const ledBy = (leadId?: string, fallback?: string) => db.people.find((p) => p.id === leadId)?.firstName.trim() || fallback || ''
  const LIMIT = phone ? 4 : 6
  const shown = showAll ? songs : songs.slice(0, LIMIT)

  const player = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(0)
  const current = Math.min(index, Math.max(0, songs.length - 1))
  const item = songs[current]
  const track = item && db.songs.find(s => s.id === item.songId)
  const practice = (i: number) => {
    setIndex(i)
    player.current?.showModal()
  }

  const hour = new Date().getHours()
  const greeting = hour < 12 ? t('Good morning') : hour < 18 ? t('Good afternoon') : t('Good evening')

  return (
    <>
      <div className="card hero" style={{ marginBottom: '1.1rem' }}>
        <div className="muted small">{fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <h1>
          {greeting}
          {me?.firstName ? `, ${me.firstName}` : ''}
        </h1>
        {admin && (
          <div className="hero-actions">
            <a className="btn" href="#/services">{t('Plan a service')}</a>
            <a className="btn" href="#/checkins">{t('Take attendance')}</a>
            <a className="btn" href="#/songs">{t('Add a song')}</a>
            <a className="btn" href="#/finance">{t('Record contributions')}</a>
          </div>
        )}
      </div>

      <NotificationPrompt />

      <Announcements />

      <div className="two-col overview">
        <div className="stack">
          <section className={`card featured-service ${status}`}>
            <div className="service-heading">
              <span className="label">{next ? t('Your next service') : t('Next service')}</span>
              {plan && (
                <span className={`badge ${status}`}>
                  {status === 'confirmed' ? t('Confirmed') : status === 'pending' ? t('Reply needed') :
                    status === 'declined' ? t('Declined') : t('Not scheduled')}
                </span>
              )}
            </div>
            {plan ? (
              <>
                <a className="next-title" href={`#/services/${plan.id}`}>
                  {plan.title} <span aria-hidden="true">›</span>
                </a>
                <div className="service-when">
                  <time className="service-date" dateTime={plan.date} aria-label={fmtDate(plan.date)}>
                    <span>{fmtDate(plan.date, { month: 'short' })}</span>
                    <b>{fmtDate(plan.date, { day: 'numeric' })}</b>
                    <span>{fmtDate(plan.date, { weekday: 'short' })}</span>
                  </time>
                  <div className="service-time">
                    <span>{arrival ? t('Arrive by') : t('Service starts')}</span>
                    {mainTime ? <strong>{fmtTime(mainTime)}</strong> : <b>{t('Time to be confirmed')}</b>}
                    {arrival && <small>{plan.time ? t('Service starts at {time}', {time: fmtTime(plan.time).replaceAll(' ', '\u00a0')}) : t('Service time to be confirmed')}</small>}
                  </div>
                </div>
                {next && (
                  <>
                    {status !== 'declined' && (
                      <div className="service-role">{t('Your role')} <b>{next.a.position || (me?.voice && t(me.voice)) || t('To be confirmed')}</b></div>
                    )}
                    <Respond plan={plan} a={next.a} showBadge={false} />
                    <a className="all-mine" href="#/services" onClick={() => sessionStorage.setItem('svc-view', 'mine')}>{t('My schedule')} →</a>
                  </>
                )}
              </>
            ) : (
              <p className="muted">{t('Nothing planned yet.')}</p>
            )}
          </section>

          {rehearsal && (
            <a href={`#/calendar/${rehearsal.date}`} className="rehearsal-strip">
              <Icon name="calendar" size={24} />
              <span><small>{t('Next rehearsal')}</small><strong>{shortDate(rehearsal.date)} · {fmtTime(rehearsal.start)}</strong></span>
              <span aria-hidden="true">→</span>
            </a>
          )}

          {songs.length > 0 && (
            <div className="card setlist">
              <div className="spread">
                <div>
                  <h2>{t('Songs to prepare')}</h2>
                  {songPlan && (
                    <a className="setlist-for" href={`#/services/${songPlan.id}`}>
                      {songPlan.title} · {songDays === 0 ? t('Today') : songDays === 1 ? t('Tomorrow') : shortDate(songPlan.date)}
                    </a>
                  )}
                </div>
                <button className="practice-start" onClick={() => practice(0)}><Icon name="songs" />{t('Practice')}</button>
              </div>
              {withSongs.length > 1 && (
                <div className="picks setlist-services" role="group" aria-label={t('Choose a service')}>
                  {withSongs.map((p) => (
                    <button
                      key={p.id}
                      className="pick"
                      title={p.title}
                      aria-label={`${p.title}, ${shortDate(p.date)}`}
                      aria-pressed={p === songPlan}
                      onClick={() => {
                        setPick(p.id)
                        setIndex(0)
                        setShowAll(false)
                      }}
                    >
                      <b>{fmtDate(p.date, { weekday: 'short' })}</b> {fmtDate(p.date, { day: 'numeric' })}
                    </button>
                  ))}
                </div>
              )}
              <ol className="items songs">
                {shown.map((item, i) => {
                  const song = db.songs.find((s) => s.id === item.songId)
                  return (
                    <li key={item.id} className={item.section && item.section !== shown[i - 1]?.section ? 'starts-section' : ''} data-section={item.section}>
                      <Art song={song} n={i + 1} />
                      <button className="track-title" onClick={() => practice(i)}>
                        <strong>{item.title}</strong>
                        <small>{[song?.artist || song?.author, ledBy(item.leadId, song?.lead) && t('Led by {name}', { name: ledBy(item.leadId, song?.lead) })].filter(Boolean).join(' · ')}</small>
                      </button>
                      {song?.key && <span className="key" title={t('Key')}>{song.key}</span>}
                      <SongLink url={song?.link} />
                    </li>
                  )
                })}
              </ol>
              {songs.length > LIMIT && (
                <button className="ghost sm" onClick={() => setShowAll(!showAll)}>
                  {showAll ? t('Show fewer') : t('Show all {n} songs', { n: songs.length })}
                </button>
              )}
              {unchosen > 0 && songPlan && (
                <a className="setlist-open" href={`#/services/${songPlan.id}`}>
                  {unchosen === 1 ? t('1 more song still to be chosen') : t('{n} more songs still to be chosen', { n: unchosen })}
                </a>
              )}
              <dialog className="practice" ref={player} aria-label={t('Practice')}>
                <div className="spread">
                  <strong>{t('Practice')} · {current + 1} / {songs.length}</strong>
                  <button onClick={() => player.current?.close()}>{t('Close')}</button>
                </div>
                <section key={item?.id} aria-live="polite">
                  <h2>{item?.title || t('Songs')}</h2>
                  <p>{track?.artist || track?.author}</p>
                  <div className="metrics">
                    {track?.key && <b>{track.key}</b>}
                    {track?.bpm && <b>{track.bpm} {t('BPM')}</b>}
                    {track?.timeSignature && <b>{track.timeSignature}</b>}
                  </div>
                  {ledBy(item?.leadId, track?.lead) && <p>{t('Led by {name}', { name: ledBy(item?.leadId, track?.lead) })}</p>}
                  {track?.notes && <p style={{whiteSpace:'pre-wrap'}}>{track.notes}</p>}
                  <span className="practice-links">
                    <SongLink url={track?.link} />
                    {track && !track.lyrics && <a className="listen out" href={lyricsSearch(track)} target="_blank" rel="noopener noreferrer">{t('Lyrics')}</a>}
                  </span>
                  {track?.lyrics && <p className="practice-lyrics">{track.lyrics}</p>}
                </section>
                <div className="spread">
                  <button disabled={current === 0} onClick={() => setIndex(current-1)}>{t('Previous song')}</button>
                  <button disabled={current >= songs.length-1} onClick={() => setIndex(current+1)}>{t('Next song')}</button>
                </div>
              </dialog>
            </div>
          )}

          {later.length > 0 && (
            <div className="card">
              <div className="label">{t('After that')}</div>
              <ul className="items">
                {later.map(({ plan: p, a }) => (
                  <li key={a.id} className="wrap">
                    <div className="grow">
                      <a href={`#/services/${p.id}`}>
                        <strong>{p.title}</strong>
                      </a>
                      <div className="muted small">
                        {shortDate(p.date)}, {fmtTime(p.callTime || p.time) || t('time to be confirmed')} · {a.position}
                      </div>
                    </div>
                    <Respond plan={p} a={a} />
                  </li>
                ))}
              </ul>
              {others.length > later.length && (
                <a className="more-link" href="#/services">
                  {t('All my services ({n})', { n: mine.length })} →
                </a>
              )}
            </div>
          )}
        </div>

        <div className="stack">
          {admin && <Attention plans={upcoming} />}

          <button className="home-more-toggle" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? t('Show less') : t('More: chat, contributions, days off, birthdays')}
          </button>
          <div className={more ? 'home-more open' : 'home-more'}>
          <ChatTeaser />

          {admin ? (
            <>
              <a className="card glance-one" href="#/finance">
                <span className="label" style={{ margin: 0 }}>
                  {t('Contributions this month')}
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

          <Availability />

          <Birthdays />
          </div>
        </div>
      </div>
    </>
  )
}

/** What an administrator should deal with first, nearest service first. */
function Attention({ plans }: { plans: Plan[] }) {
  const db = useDB()
  const lines = attentionLines(plans, db.people, today()).map((l) => ({
    plan: l.plan,
    tone: l.tone,
    edit: l.edit,
    text:
      (l.kind === 'declined'
        ? l.count === 1 ? t('1 person declined') : t('{n} people declined', { n: l.count })
        : l.kind === 'pending'
          ? l.count === 1 ? t('1 person has not answered') : t('{n} people have not answered', { n: l.count })
          : l.kind === 'unavailable'
            ? t('Scheduled but unavailable: {names}', { names: l.names })
            : l.kind === 'empty'
              ? t('No one scheduled')
              : t('No songs chosen')),
  }))
  // One row per service, with everything that service still needs.
  const ids = [...new Set(lines.map((l) => l.plan.id))]
  const groups = ids.map((id) => lines.filter((l) => l.plan.id === id)).map((list) => ({
    plan: list[0].plan,
    urgent: list.some((l) => l.tone === 'red'),
    next: list[0].plan.id === plans[0]?.id,
    href: `#/services/${list[0].plan.id}${list.some((l) => l.edit) ? '/edit' : ''}`,
    needs: list.map((l) => l.text),
  }))
  const nextPlan = plans[0]
  const s = nextPlan ? planSummary(nextPlan) : null

  return (
    <div className="card coordinator">
      {nextPlan && s && (
        <a className="staff-line" href={`#/services/${nextPlan.id}`}>
          <span className="label">{t('Team for {service}', { service: `${nextPlan.title} · ${shortDate(nextPlan.date)}` })}</span>
          {s.total > 0 ? (
            <>
              <span className="staff-meter tall" aria-hidden="true">
                {s.confirmed > 0 && <i className="ok" style={{ flexGrow: s.confirmed }} />}
                {s.pending > 0 && <i className="wait" style={{ flexGrow: s.pending }} />}
                {s.declined > 0 && <i className="bad" style={{ flexGrow: s.declined }} />}
              </span>
              <span className="facts-line">
                <span className="fact ok">{t('{n} confirmed', { n: s.confirmed })}</span>
                {s.pending > 0 && <span className="fact wait">{t('{n} waiting', { n: s.pending })}</span>}
                {s.declined > 0 && <span className="fact bad">{t('{n} declined', { n: s.declined })}</span>}
              </span>
            </>
          ) : (
            <span className="fact wait">{t('No one scheduled')}</span>
          )}
        </a>
      )}
      <div className="label">{t('Needs your attention')}</div>
      {lines.length === 0 ? (
        <p className="muted">{t('All clear for the next two weeks.')}</p>
      ) : (
        <div className="needs">
          {groups.slice(0, 4).map((g) => {
            const d = new Date(g.plan.date + 'T12:00')
            return (
              <a key={g.plan.id} className={g.next ? 'plan-row urgent next' : g.urgent ? 'plan-row urgent' : 'plan-row'} href={g.href}>
                <span className="date-tile">
                  <small>{fmtDate(g.plan.date, { month: 'short' })}</small>
                  <strong>{d.getDate()}</strong>
                </span>
                <span className="grow">
                  <span>{g.plan.title}{g.next && <em className="next-flag">{t('Next service')}</em>}</span>
                  <small className="muted">{g.needs.join(' · ')}</small>
                </span>
                <span aria-hidden="true">›</span>
              </a>
            )
          })}
          {groups.length > 4 && <p className="muted small">{t('and {n} more', { n: groups.length - 4 })}</p>}
        </div>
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
        {t('Contributions this month')}
      </span>
      <strong>{money(months.get(month) ?? 0, currency)}</strong>
    </a>
  )
}

/** The newest chat message, so Home shows there is something to read. */
function ChatTeaser() {
  const db = useDB()
  const last = [...(db.messages ?? [])].sort((a, b) => a.at.localeCompare(b.at)).pop()
  if (!last) return null
  return (
    <a className="card chat-teaser" href="#/chat">
      <span className="label">{t('Latest in chat')}</span>
      <strong>{last.by}</strong>
      <span className="muted small">{last.text.replace(/https?:\/\/\S+/g, '').replace(/\s*\n\s*/g, ' · ').slice(0, 140)}</span>
    </a>
  )
}
