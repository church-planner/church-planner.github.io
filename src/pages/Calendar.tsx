import { useEffect, useState } from 'react'
import { useIsAdmin } from '../auth'
import { SUPABASE_URL, supabase } from '../cloud'
import { locale, t } from '../i18n'
import { calendarItems, type CalItem } from '../logic/calendar'
import { remove, save, uid, useDB } from '../store'
import { useMe } from './Mine'
import type { ChurchEvent, Plan } from '../types'
import CalendarAsk, { type CalendarEntry } from '../CalendarAsk'
import { Field, Header, Modal, formData, toast, fmtDate, today, ymd, fmtTime } from '../ui'

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const KINDS = [['service', 'Service'], ['rehearsal', 'Rehearsal'], ['event', 'Event'], ['birthday', 'Birthday'], ['away', 'Unavailable']] as const

/** Two events clash when they share a room on the same day and their times overlap. */
function findConflict(ev: ChurchEvent, all: ChurchEvent[]) {
  if (!ev.room.trim() || !ev.start || !ev.end) return undefined
  return all.find(
    (o) =>
      o.id !== ev.id &&
      o.date === ev.date &&
      o.room.trim().toLowerCase() === ev.room.trim().toLowerCase() &&
      o.start &&
      o.end &&
      ev.start < o.end &&
      o.start < ev.end,
  )
}

const label = (i: CalItem) =>
  i.kind === 'birthday' ? t('Birthday: {name}', { name: i.title })
    : i.kind === 'away' ? (i.mine ? t('You are unavailable') : t('Away: {names}', { names: i.title }))
      : i.title
const detail = (i: CalItem) =>
  [i.kind === 'service' && !i.time ? t('Time to be confirmed') : fmtTime(i.time), i.room, i.planTitle, i.role && t('You: {role}', { role: i.role }),
    i.role && i.callTime && t('Arrive by {time}', { time: fmtTime(i.callTime) }), i.pending && t('Please answer')]
    .filter(Boolean).join(' · ')

/** Lets a member add the choir schedule to their phone's calendar, where it then stays up to date. */
function Subscribe({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState('')
  const [failed, setFailed] = useState(false)
  const load = async (reset = false) => {
    const { data, error } = await supabase.rpc('my_calendar_token', { reset })
    if (error || typeof data !== 'string') return setFailed(true)
    setToken(data)
    if (reset) toast(t('New link created. The old one no longer works.'))
  }
  useEffect(() => { void load() }, [])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [onClose])
  const url = token ? `${SUPABASE_URL}/functions/v1/calendar-feed?t=${token}` : ''
  const webcal = url.replace(/^https:/, 'webcal:')
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal subscribe" role="dialog" aria-label={t('Subscribe to the calendar')}>
        <div className="modal-head">
          <h2>{t('Subscribe to the calendar')}</h2>
          <button className="ghost" onClick={onClose} aria-label={t('Close')}>✕</button>
        </div>
        <p>{t('Services, rehearsals and events appear in your phone’s calendar and stay up to date. Your role is shown on the services you are on.')}</p>
        {failed ? <p className="notice bad">{t('The link could not be created. Check your connection and try again.')}</p> : !url ? <p className="muted">{t('Loading…')}</p> : (
          <>
            <div className="subscribe-actions">
              <a className="btn primary" href={webcal}>{t('Add to Apple Calendar')}</a>
              <a className="btn" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noopener noreferrer">{t('Add to Google Calendar')}</a>
              <button onClick={() => void navigator.clipboard.writeText(url).then(() => toast(t('Link copied.')), () => toast(t('Could not copy. Select the link and copy it.')))}>{t('Copy link')}</button>
            </div>
            <input readOnly value={url} aria-label={t('Calendar link')} onFocus={(e) => e.currentTarget.select()} />
            <p className="muted small">{t('This link is private to you: anyone who has it can see the schedule. Calendar apps check for changes every few hours.')}</p>
            <button className="ghost sm" onClick={() => { if (confirm(t('Create a new link? Calendars using the old one will stop updating.'))) void load(true) }}>{t('Reset my link')}</button>
          </>
        )}
      </div>
    </div>
  )
}

export default function Calendar({ requestedDay = '' }: { requestedDay?: string }) {
  const initialDay = /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) &&
    ymd(new Date(requestedDay + 'T12:00:00')) === requestedDay ? requestedDay : ''
  const db = useDB()
  const admin = useIsAdmin()
  const me = useMe()
  const [month, setMonth] = useState(() => {
    const d = initialDay ? new Date(initialDay + 'T12:00:00') : new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [editing, setEditing] = useState<ChurchEvent | null>(null)
  const [subscribing, setSubscribing] = useState(false)
  const [mineOnly, setMineOnly] = useState(false)
  const [showMonth, setShowMonth] = useState(false)
  const [day, setDay] = useState(initialDay)
  const [showPast, setShowPast] = useState(false)
  const [swipe, setSwipe] = useState<[number, number] | null>(null)
  const [adding, setAdding] = useState<CalendarEntry | null>(null)
  const [pickDay, setPickDay] = useState('')
  const [rehearsal, setRehearsal] = useState<string | null>(null)
  const isNew = editing ? !db.events.some((e) => e.id === editing.id) : false

  const key = ymd(month).slice(0, 7)
  const shift = (n: number) => {
    setDay('')
    setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  }
  const goToday = () => {
    const d = new Date()
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
    setDay(today())
  }
  const items = calendarItems(db, key, me?.id, admin).filter((i) => !mineOnly || i.mine)
  const on = (date: string) => items.filter((i) => i.date === date)
  // The day whose details are shown beside the month: the one picked, else today, else the next thing happening.
  const focus = day || (today().startsWith(key) ? today() : items.find((i) => i.kind !== 'birthday' && i.kind !== 'away')?.date ?? `${key}-01`)

  // The agenda starts at today: what already happened this month is one tap away.
  const earlier = !day && !showPast && today().startsWith(key) ? items.filter((i) => i.date < today()).length : 0
  const agenda = day ? on(day) : earlier ? items.filter((i) => i.date >= today()) : items
  // What is next, whatever month is on screen.
  const nowKey = today().slice(0, 7)
  const after = new Date(Number(nowKey.slice(0, 4)), Number(nowKey.slice(5)), 1)
  const coming = [...calendarItems(db, nowKey, me?.id, admin), ...calendarItems(db, ymd(after).slice(0, 7), me?.id, admin)]
    .filter((i) => i.date >= today() && i.kind !== 'birthday' && i.kind !== 'away' && (!mineOnly || i.mine))
    .slice(0, 4)
  const agendaDays = [...new Set(agenda.map((i) => i.date))]
  const tomorrow = ymd(new Date(Date.now() + 86400000))
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1)
  const counts = KINDS.map(([kind, name]) => [kind, name, items.filter((i) => i.kind === kind).length] as const).filter((x) => x[2] > 0)

  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells: (string | null)[] = [
    ...Array<null>(month.getDay()).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => ymd(new Date(month.getFullYear(), month.getMonth(), i + 1))),
  ]
  while (cells.length % 7) cells.push(null)

  const newEvent = (date: string): ChurchEvent => ({ id: uid(), title: '', date, start: '18:00', end: '19:00', room: '', description: '' })

  /** What goes into someone's own calendar for one line of the agenda. */
  const entryOf = (i: CalItem): CalendarEntry => {
    const plan = i.planId ? db.plans.find((p) => p.id === i.planId) : undefined
    const end = i.event?.end ?? (i.kind === 'service' ? plan?.endTime : plan?.times?.find((x) => i.key === 'time' + plan.id + x.id)?.end) ?? ''
    return {
      uid: i.key,
      title: i.planTitle ? `${i.title} · ${i.planTitle}` : i.title,
      date: i.date,
      time: i.time,
      end,
      description: [i.role && t('You: {role}', { role: i.role }), i.role && i.callTime && t('Arrive by {time}', { time: fmtTime(i.callTime) }), i.room, i.event?.description].filter(Boolean).join('\n'),
    }
  }
  const addable = (date: string) => on(date).filter((i) => i.kind !== 'birthday' && i.kind !== 'away')
  // One thing that day: ask straight away. Several: let them pick which.
  const addDay = (date: string) => {
    const list = addable(date)
    if (list.length === 1) setAdding(entryOf(list[0]))
    else if (list.length) setPickDay(date)
  }
  const upcomingPlans = db.plans.filter((p) => p.date >= today()).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))

  const clock = new Date().toTimeString().slice(0, 5)
  const upNext = items
    .filter((i) => (i.kind === 'service' || i.kind === 'rehearsal') && (i.date > today() || (i.date === today() && (!i.time || i.time >= clock))))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]

  const row = (i: CalItem, withDate: boolean) => {
    // The time gets its own tag; the line under the title keeps the rest.
    const at = !withDate && i.time ? fmtTime(i.time) : ''
    const full = detail(i) || ''
    const rest = at && full.startsWith(at) ? full.slice(at.length).replace(/^\s*·\s*/, '') : full
    const content = <>
      {withDate && <time dateTime={i.date}><small>{fmtDate(i.date, { weekday: 'short' })}</small>{Number(i.date.slice(8))}</time>}
      <span>
        {at && <i className="at">{at}</i>}
        {i.role && <em className="yours-tag">{t('You')}</em>}<strong>{label(i)}</strong>{rest && <small>{rest}</small>}
      </span>
      {(i.planId || i.event) && <b aria-hidden="true">›</b>}
    </>
    const cls = `k-${i.kind}${i.role ? ' mine' : ''}`
    return i.planId ? <a key={i.key} className={cls} href={`#/services/${i.planId}`}>{content}</a>
      : i.event ? <button key={i.key} className={cls} onClick={() => setEditing(i.event!)}>{content}</button>
        : <div key={i.key} className={cls}>{content}</div>
  }

  return (
    <>
      <Header title={t('Calendar')}>
        <button onClick={() => shift(-1)} aria-label={t('Previous month')}>
          ←
        </button>
        <strong className="cal-nav" style={{ minWidth: '9.5rem', textAlign: 'center' }}>
          <span className="wide">{month.toLocaleDateString(locale(),{ month: 'long', year: 'numeric' })}</span>
          <span className="narrow">{month.toLocaleDateString(locale(),{ month: 'short', year: 'numeric' })}</span>
        </strong>
        <button onClick={() => shift(1)} aria-label={t('Next month')}>
          →
        </button>
        <button onClick={goToday}>{t('Today')}</button>
        <button className="primary admin-only new-event" aria-label={t('New event')} onClick={() => setEditing(newEvent(day || (today().startsWith(key) ? today() : ymd(month))))}>
          <span className="wide">{t('New event')}</span><span className="narrow" aria-hidden="true">+</span>
        </button>
      </Header>

      <div className={showMonth ? 'cal-tools month-on' : 'cal-tools'}>
        <div className="seg">
          <button className={!mineOnly ? 'on' : ''} aria-pressed={!mineOnly} onClick={() => setMineOnly(false)}>{t('Everything')}</button>
          <button className={mineOnly ? 'on' : ''} aria-pressed={mineOnly} onClick={() => setMineOnly(true)}>{t('Mine only')}</button>
        </div>
        <button onClick={() => setSubscribing(true)}>{t('Subscribe')}</button>
        <ul className="legend" aria-label={t('Colours')}>
          {counts.map(([kind, name, n]) => <li key={kind} className={`k-${kind}`}><i />{t(name)} <b>{n}</b></li>)}
        </ul>
      </div>

      <div className="phone-calendar">
        <div className="phone-bar">
          <div className="seg">
            <button className={!showMonth ? 'on' : ''} aria-pressed={!showMonth} onClick={() => { setShowMonth(false); setDay('') }}>{t('Agenda')}</button>
            <button className={showMonth ? 'on' : ''} aria-pressed={showMonth} onClick={() => setShowMonth(true)}>{t('Month')}</button>
          </div>
          <button className="mine-toggle" aria-pressed={mineOnly} onClick={() => setMineOnly(!mineOnly)}>{t('Mine only')}</button>
        </div>
        {showMonth && <div className="date-picker"
          onTouchStart={(e) => setSwipe([e.touches[0].clientX, e.touches[0].clientY])}
          onTouchEnd={(e) => {
            if (!swipe) return
            const dx = e.changedTouches[0].clientX - swipe[0], dy = e.changedTouches[0].clientY - swipe[1]
            setSwipe(null)
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1)
          }}>
          {DOW.map(d => <strong key={d}>{t(d)}</strong>)}
          {cells.map((date,i) => date ? (
            <button key={date} aria-label={fmtDate(date)} aria-pressed={day === date}
              aria-current={date === today() ? 'date' : undefined} onClick={() => setDay(day === date ? '' : date)}>
              {Number(date.slice(8))}
              <span className="dots">{[...new Set(on(date).map((x) => x.kind))].slice(0, 4).map((k) => <i key={k} className={`k-${k}`} />)}</span>
            </button>
          ) : <span key={i}/>)}
        </div>}
        {day && <button className="clear-day" onClick={() => setDay('')}>{t('All dates')} ×</button>}
        {!day && (
          <header className="month-band team-band" key={key}>
            <h2>{month.toLocaleDateString(locale(), { month: 'long' })}</h2>
            <b className="month-year" aria-hidden="true">{month.getFullYear()}</b>
            <p className="facts">
              <span className="k-service">{t('Services')} {items.filter((i) => i.kind === 'service').length}</span>
              <span className="k-rehearsal">{t('Rehearsals')} {items.filter((i) => i.kind === 'rehearsal').length}</span>
              <span className="yours">{t('Yours')} {items.filter((i) => i.role).length}</span>
            </p>
            {upNext && (
              <p className="up-next">
                <small>{t('Up next')}</small>
                <strong>{upNext.title}</strong>
                <span>{upNext.date === today() ? t('Today') : upNext.date === tomorrow ? t('Tomorrow') : fmtDate(upNext.date, { weekday: 'short', month: 'short', day: 'numeric' })}{upNext.time ? ` · ${fmtTime(upNext.time)}` : ''}</span>
              </p>
            )}
          </header>
        )}
        <div className="agenda" aria-live="polite">
          {earlier > 0 && <button className="ghost sm earlier" onClick={() => setShowPast(true)}>{t('Show earlier this month ({n})', { n: earlier })}</button>}
          {!agenda.length && <p className="agenda-empty">{day ? t('Nothing on this day.') : mineOnly ? t('Nothing for you this month.') : earlier ? t('Nothing else this month.') : t('No events scheduled.')}</p>}
          {agendaDays.map((d) => (
            <section key={d} className={`agenda-day${d === today() ? ' is-today' : ''}${d < today() ? ' is-past' : ''}`}>
              <time dateTime={d} role="button" tabIndex={0} title={t('Add to my calendar')} aria-label={`${fmtDate(d)}: ${t('Add to my calendar')}`}
                onClick={() => addDay(d)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addDay(d) } }}>
                <small>{fmtDate(d, { weekday: 'short' })}</small>
                <b>{Number(d.slice(8))}</b>
                {(d === today() || d === tomorrow) && <em>{d === today() ? t('Today') : t('Tomorrow')}</em>}
                {addable(d).length > 0 && <i aria-hidden="true">+</i>}
              </time>
              <div className="agenda-list">{agenda.filter((i) => i.date === d).map((i) => row(i, false))}</div>
            </section>
          ))}
        </div>
        {day && <button className="admin-only" onClick={() => setEditing(newEvent(day))}>{t('Add event on this day')}</button>}
        <button className="admin-only" onClick={() => setRehearsal(day)}>{t('Add a rehearsal for a service')}</button>
        {!day && (
          <div className="agenda-foot">
            <button onClick={() => { shift(1); scrollTo({ top: 0 }) }}>{nextMonth.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })} →</button>
            <button className="ghost" onClick={() => setSubscribing(true)}>{t('Add this calendar to my phone')}</button>
          </div>
        )}
      </div>

      <div className="cal-wrap">
        <div className="cal">
          {DOW.map((d) => (
            <div key={d} className="dow">
              {t(d)}
            </div>
          ))}
          {cells.map((date, i) => {
            // A week with nothing in it takes less room, so the busy weeks stand out.
            const week = cells.slice(i - (i % 7), i - (i % 7) + 7)
            const quiet = week.every((d) => !d || !on(d).length) ? ' quiet' : ''
            if (date === null) return <div key={i} className={`day out${quiet}`} />
            const list = on(date)
            return (
              <div key={i} role="button" tabIndex={0} aria-label={fmtDate(date)} aria-pressed={focus === date}
                className={`day${quiet} ${date === today() ? 'today' : ''} ${focus === date ? 'linked-day' : ''} ${date < today() ? 'past' : ''}`}
                onClick={() => setDay(date)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDay(date) } }}>
                <span className="n">{Number(date.slice(8))}</span>
                {list.slice(0, 3).map((x) => {
                  const cls = `chip k-${x.kind}${x.role ? ' mine' : ''}`
                  const inner = <>{x.time && <b>{fmtTime(x.time)}</b>} {label(x)}</>
                  // A service opens straight from the grid; anything else shows in the panel beside it.
                  return x.planId
                    ? <a key={x.key} className={cls} title={label(x)} href={`#/services/${x.planId}`} onClick={(e) => e.stopPropagation()}>{inner}</a>
                    : <span key={x.key} className={cls} title={label(x)}>{inner}</span>
                })}
                {list.length > 3 && <span className="more">{t('+{n} more', { n: list.length - 3 })}</span>}
              </div>
            )
          })}
        </div>
        <aside className="day-panel" aria-live="polite">
          <div className="label">{focus === today() ? t('Today') : fmtDate(focus, { weekday: 'long' })}</div>
          <h2>{fmtDate(focus, { month: 'long', day: 'numeric' })}</h2>
          <div className="agenda-list">
            {!on(focus).length && <p className="muted">{t('Nothing on this day.')}</p>}
            {on(focus).map((i) => row(i, false))}
          </div>
          {addable(focus).length > 0 && <button onClick={() => addDay(focus)}>{t('Add to my calendar')}</button>}
          <button className="admin-only" onClick={() => setEditing(newEvent(focus))}>{t('Add event on this day')}</button>
          <button className="admin-only" onClick={() => setRehearsal(focus)}>{t('Add a rehearsal for a service')}</button>
          {coming.length > 0 && (
            <div className="coming">
              <div className="label">{t('Coming up')}</div>
              {coming.map((i) => {
                const inner = <>
                  <small>{fmtDate(i.date, { weekday: 'short', month: 'short', day: 'numeric' })}{i.time ? ` · ${fmtTime(i.time)}` : ''}</small>
                  <strong>{label(i)}</strong>
                </>
                const cls = `coming-row k-${i.kind}`
                return i.planId ? <a key={i.key} className={cls} href={`#/services/${i.planId}`}>{inner}</a>
                  : <button key={i.key} className={cls} onClick={() => setDay(i.date)}>{inner}</button>
              })}
            </div>
          )}
        </aside>
      </div>

      {subscribing && <Subscribe onClose={() => setSubscribing(false)} />}
      {adding && <CalendarAsk entry={adding} onClose={() => setAdding(null)} />}
      {pickDay && (
        <Modal title={t('Add to my calendar')} onClose={() => setPickDay('')}>
          <p className="muted">{fmtDate(pickDay)}</p>
          <div className="agenda-list pick-list">
            {addable(pickDay).map((i) => (
              <button key={i.key} className={`k-${i.kind}`} onClick={() => { setPickDay(''); setAdding(entryOf(i)) }}>
                <span>{i.role && <em className="yours-tag">{t('You')}</em>}<strong>{label(i)}</strong>{detail(i) && <small>{detail(i)}</small>}</span>
                <b aria-hidden="true">+</b>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {rehearsal !== null && (
        <Modal title={t('Add a rehearsal for a service')} onClose={() => setRehearsal(null)}>
          {!upcomingPlans.length ? <p className="muted">{t('Create the service first, then add its rehearsal.')}</p> : (
            <form
              className="form"
              onSubmit={(e) => {
                const f = formData(e) as { planId: string; label: string; date: string; start: string; end: string }
                const plan = db.plans.find((p) => p.id === f.planId)
                if (!plan) return
                if (f.start && f.end && f.end <= f.start) return toast(t('The end time must be after the start time.'))
                const next: Plan = { ...plan, times: [...(plan.times ?? []), { id: uid(), label: f.label.trim() || t('Rehearsal'), date: f.date, start: f.start, end: f.end }] }
                save('plans', next)
                toast(t('Added to {service}. It shows on the service, the calendar and the weekly email.', { service: plan.title }))
                setRehearsal(null)
              }}
            >
              <div className="full">
                <Field label={t('For which service?')}>
                  <select name="planId" required defaultValue="">
                    <option value="" disabled>{t('Choose a service…')}</option>
                    {upcomingPlans.map((p) => <option key={p.id} value={p.id}>{fmtDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {p.title}</option>)}
                  </select>
                </Field>
              </div>
              <div className="full">
                <Field label={t('What is it?')}>
                  <input name="label" defaultValue={t('Rehearsal')} required />
                </Field>
              </div>
              <div className="full">
                <Field label={t('Date')}>
                  <input name="date" type="date" defaultValue={rehearsal || today()} required />
                </Field>
              </div>
              <Field label={t('Starts')}>
                <input name="start" type="time" defaultValue="18:00" required />
              </Field>
              <Field label={t('Ends')}>
                <input name="end" type="time" defaultValue="19:00" />
              </Field>
              <div className="form-actions">
                <span />
                <button className="primary">{t('Save')}</button>
              </div>
            </form>
          )}
        </Modal>
      )}
      {editing && (
        <Modal title={isNew ? t('New event') : t('Edit event')} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const ev: ChurchEvent = { ...editing, ...formData(e) }
              if (ev.start && ev.end && ev.end <= ev.start) return toast(t('The end time must be after the start time.'))
              const clash = findConflict(ev, db.events)
              if (
                clash &&
                !confirm(
                  t('"{title}" already has {room} from {start} to {end} that day. Save anyway?', {
                    title: clash.title,
                    room: clash.room,
                    start: clash.start,
                    end: clash.end,
                  }),
                )
              )
                return
              save('events', ev)
              setEditing(null)
            }}
          >
            <div className="full">
              <Field label={t('Title')}>
                <input name="title" defaultValue={editing.title} required autoFocus />
              </Field>
            </div>
            <div className="full">
              <Field label={t('Date')}>
                <input name="date" type="date" defaultValue={editing.date} required />
              </Field>
            </div>
            <Field label={t('Starts')}>
              <input name="start" type="time" defaultValue={editing.start} />
            </Field>
            <Field label={t('Ends')}>
              <input name="end" type="time" defaultValue={editing.end} />
            </Field>
            <div className="full">
              <Field label={t('Room (used to warn about double bookings)')}>
                <input name="room" defaultValue={editing.room} list="rooms" />
              </Field>
              <datalist id="rooms">
                {[...new Set(db.events.map((e) => e.room).filter(Boolean))].map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
            <div className="full">
              <Field label={t('Description')}>
                <textarea name="description" rows={3} defaultValue={editing.description} />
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
                    if (confirm(t('Delete "{title}"?', { title: editing.title }))) {
                      remove('events', editing.id)
                      setEditing(null)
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
