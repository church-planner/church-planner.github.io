import { useState } from 'react'
import { isAdminNow } from '../auth'
import { locale, t } from '../i18n'
import { remove, save, uid, useDB } from '../store'
import { useMe } from './Mine'
import type { ChurchEvent } from '../types'
import { Field, Header, Modal, formData, toast, fmtDate, today, ymd, fmtTime } from '../ui'

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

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

export default function Calendar({ requestedDay = '' }: { requestedDay?: string }) {
  const initialDay = /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) &&
    ymd(new Date(requestedDay + 'T12:00:00')) === requestedDay ? requestedDay : ''
  const db = useDB()
  const [month, setMonth] = useState(() => {
    const d = initialDay ? new Date(initialDay + 'T12:00:00') : new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [editing, setEditing] = useState<ChurchEvent | null>(null)
  const me = useMe()
  /** The position I accepted in a plan, so my serving dates stand out on the calendar. */
  const myRole = (planId: string) =>
    me && db.plans.find((p) => p.id === planId)?.assignments.find((a) => a.personId === me.id && a.status === 'confirmed')?.position
  const isNew = editing ? !db.events.some((e) => e.id === editing.id) : false

  const [showMonth, setShowMonth] = useState(false)
  const [day, setDay] = useState(initialDay)
  const shift = (n: number) => {
    setDay('')
    setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  }
  const agenda = [
    ...db.plans.map(p => ({ ...p, event: null, role: myRole(p.id) })),
    ...db.events.map(e => ({ ...e, time: e.start, event: e, role: '' })),
  ].filter(item => item.date.startsWith(ymd(month).slice(0, 7)))
    .sort((a,b) => (a.date + a.time).localeCompare(b.date + b.time))
  const entries = agenda.filter(item => !day || item.date === day)

  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells: (string | null)[] = [
    ...Array<null>(month.getDay()).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => ymd(new Date(month.getFullYear(), month.getMonth(), i + 1))),
  ]
  while (cells.length % 7) cells.push(null)

  const newEvent = (date: string): ChurchEvent => ({ id: uid(), title: '', date, start: '18:00', end: '19:00', room: '', description: '' })

  return (
    <>
      <Header title={t('Calendar')}>
        <button onClick={() => shift(-1)} aria-label={t('Previous month')}>
          ←
        </button>
        <strong style={{ minWidth: '9.5rem', textAlign: 'center' }}>
          {month.toLocaleDateString(locale(),{ month: 'long', year: 'numeric' })}
        </strong>
        <button onClick={() => shift(1)} aria-label={t('Next month')}>
          →
        </button>
        <button className="primary admin-only" onClick={() => setEditing(newEvent(day || (today().startsWith(ymd(month).slice(0,7)) ? today() : ymd(month))))}>
          {t('New event')}
        </button>
      </Header>

      <div className="phone-calendar">
        <div className="seg">
          <button className={!showMonth ? 'on' : ''} aria-pressed={!showMonth} onClick={() => { setShowMonth(false); setDay('') }}>{t('Agenda')}</button>
          <button className={showMonth ? 'on' : ''} aria-pressed={showMonth} onClick={() => setShowMonth(true)}>{t('Month')}</button>
        </div>
        {showMonth && <div className="date-picker">
          {DOW.map(d => <strong key={d}>{t(d)}</strong>)}
          {cells.map((date,i) => date ? (
            <button key={date} aria-label={fmtDate(date)} aria-pressed={day === date}
              aria-current={date === today() ? 'date' : undefined} onClick={() => setDay(day === date ? '' : date)}>
              {Number(date.slice(8))}
              {agenda.some(item => item.date === date) && <i />}
            </button>
          ) : <span key={i}/>)}
        </div>}
        {day && <button className="clear-day" onClick={() => setDay('')}>{t('All dates')} ×</button>}
        <div className="agenda-list" aria-live="polite">
          {!entries.length && <p>{t('No events scheduled.')}</p>}
          {entries.map(item => {
            const content = <>
              <time dateTime={item.date}><small>{fmtDate(item.date, {weekday:'short'})}</small>{Number(item.date.slice(8))}</time>
              <span><strong>{item.title}</strong><small>{[fmtTime(item.time), item.event?.room, item.role].filter(Boolean).join(' · ')}</small></span>
              <b aria-hidden="true">›</b>
            </>
            return item.event
              ? <button key={'event'+item.id} onClick={() => setEditing(item.event)}>{content}</button>
              : <a key={'plan'+item.id} href={`#/services/${item.id}`}>{content}</a>
          })}
        </div>
      </div>
      <div className="cal">
        {DOW.map((d) => (
          <div key={d} className="dow">
            {t(d)}
          </div>
        ))}
        {cells.map((date, i) =>
          date === null ? (
            <div key={i} className="day out" />
          ) : (
            <div key={i} className={`day ${date === today() ? 'today' : ''} ${day === date ? 'linked-day' : ''}`} onClick={() => isAdminNow() && setEditing(newEvent(date))}>
              <span className="n">{Number(date.slice(8))}</span>
              {db.plans
                .filter((p) => p.date === date)
                .map((p) => (
                  <a
                    key={p.id}
                    className={myRole(p.id) ? 'chip plan mine' : 'chip plan'}
                    href={`#/services/${p.id}`}
                    title={myRole(p.id) ? t('You are serving: {role}', { role: myRole(p.id) ?? '' }) : p.title}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {fmtTime(p.time)} {p.title}
                    {myRole(p.id) && ` · ${t('You: {role}', { role: myRole(p.id) ?? '' })}`}
                  </a>
                ))}
              {db.events
                .filter((e) => e.date === date)
                .sort((a, b) => a.start.localeCompare(b.start))
                .map((ev) => (
                  <button
                    key={ev.id}
                    className="chip"
                    onClick={(e) => {
                      e.stopPropagation()
                      setEditing(ev)
                    }}
                  >
                    {ev.start} {ev.title}
                  </button>
                ))}
            </div>
          ),
        )}
      </div>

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
