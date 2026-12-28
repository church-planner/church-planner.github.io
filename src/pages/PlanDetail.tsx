import RequiredRoles from './RequiredRoles'
import TimingWarning from './TimingWarning'
import { addServiceRoles, rotationTeams } from '../logic/roster'
import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { returningPicker } from '../spotify'
import { useAuth, useIsAdmin } from '../auth'
import { supabase } from '../cloud'
import ServiceDay from './ServiceDay'
import { Respond, useMe } from './Mine'
import SongPicker from './SongPicker'
import PlanTimes from './PlanTimes'
import PlanHistory from './PlanHistory'
import { flushNow, remove, save, uid, update, useDB } from '../store'
import type { AssignmentStatus, Plan } from '../types'
import { lyricsSearch, spotifyCover } from '../logic/song'
import { youtubeThumb } from '../logic/embed'
import { openSpots, roster } from '../logic/roster'
import { daysUntil, planSummary, serviceTiming } from '../logic/services'
import { Avatar, Empty, Field, Header, Modal, byName, fmtDate, formData, fullName, ymd, toast, planTimes, SongLink, partOf, fmtTime, today } from '../ui'

// Section names most churches use to break up a service; anything else can be typed in.
const SECTIONS = ['Pre-Service', 'Prayer', 'Worship', 'Message', 'Response', 'Announcements', 'Closing', 'Welcome', 'Offering', 'Communion', 'Post-Service']
const ITEMS = ['Countdown', 'Call to Worship', 'Welcome', 'Announcements', 'Prayer', 'Scripture Reading', 'Offering', 'Message', 'Altar call', 'Closing prayer', 'Communion', 'Baptism', 'Testimony', 'Video', 'Benediction']

const NEXT_STATUS: Record<AssignmentStatus, AssignmentStatus> = {
  pending: 'confirmed',
  confirmed: 'declined',
  declined: 'pending',
}

const STATUS_LABEL: Record<AssignmentStatus, string> = { pending: 'Pending', confirmed: 'Confirmed', declined: 'Declined' }

/**
 * One service plan. Everyone gets the read-only view; admins switch to `edit` (#/services/<id>/edit)
 * to change it. The view is the edit page with its controls hidden, so both always match.
 */
export default function PlanDetail({ id, edit }: { id: string; edit: boolean }) {
  const db = useDB()
  const admin = useIsAdmin()
  const me = useMe()
  const plan = db.plans.find((p) => p.id === id)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [dragId, setDragId] = useState('')
  const drag = useRef<{ id: string; x: number; y: number; active: boolean; timer: number } | null>(null)
  const endDrag = () => {
    clearTimeout(drag.current?.timer)
    drag.current = null
    setDragId('')
  }
  // While a section is being dragged on a phone, the page must not scroll under the finger.
  useEffect(() => {
    const hold = (e: TouchEvent) => {
      if (drag.current?.active) e.preventDefault()
    }
    document.addEventListener('touchmove', hold, { passive: false })
    return () => document.removeEventListener('touchmove', hold)
  }, [])
  const [delError, setDelError] = useState('')
  const [delBusy, setDelBusy] = useState(false)
  const auth = useAuth()
  const [slot, setSlot] = useState('')
  const [picking, setPicking] = useState<string | null>(() =>
    edit && auth.status === 'member' ? returningPicker(auth.userId, id) ?? null : null)
  const [teamId, setTeamId] = useState('')
  const [position, setPosition] = useState('')
  const [adding, setAdding] = useState<'' | 'item' | 'section'>('')

  if (!plan)
    return (
      <Empty>
        {t('Plan not found.')} <a href="#/services">{t('Back to services')}</a>
      </Empty>
    )

  // Each section gets its own colour, shared by the items under it, so the order reads at a glance.
  let section = -1
  let secId = ''
  const secOf: string[] = []
  const tones = plan.items.map((item) => {
    if (item.type === 'header') {
      section++
      secId = item.id
    }
    secOf.push(secId)
    return section < 0 ? '' : `tone-${section % 5}`
  })

  // Swaps a whole section (its heading and everything under it) with the one above or below.
  const moveSection = (headerId: string, dir: -1 | 1) =>
    mut((p) => {
      const starts = p.items.map((it, i) => (it.type === 'header' ? i : -1)).filter((i) => i >= 0)
      const k = starts.findIndex((i) => p.items[i].id === headerId)
      const j = k + dir
      if (k < 0 || j < 0 || j >= starts.length) return
      const end = (n: number) => (n + 1 < starts.length ? starts[n + 1] : p.items.length)
      const a = Math.min(k, j)
      const b = Math.max(k, j)
      const first = p.items.slice(starts[a], end(a))
      const second = p.items.slice(starts[b], end(b))
      p.items.splice(starts[a], first.length + second.length, ...second, ...first)
    })

  // Press and hold a section heading, then slide: the section follows the finger or the mouse.
  const sectionDrag = (headerId: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLLIElement>) => {
      if ((e.target as HTMLElement).closest('button, input, select, textarea, a')) return
      const el = e.currentTarget
      const id = e.pointerId
      clearTimeout(drag.current?.timer)
      drag.current = {
        id: headerId, x: e.clientX, y: e.clientY, active: false,
        timer: window.setTimeout(() => {
          if (!drag.current) return
          drag.current.active = true
          try { el.setPointerCapture(id) } catch { /* the pointer is already gone */ }
          navigator.vibrate?.(15)
          setDragId(headerId)
        }, 350),
      }
    },
    onPointerMove: (e: React.PointerEvent<HTMLLIElement>) => {
      const d = drag.current
      if (!d) return
      if (!d.active) {
        // Moving before the hold is over means scrolling, not dragging.
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 10) endDrag()
        return
      }
      const ids = [...new Set(secOf.filter(Boolean))]
      const at = ids.indexOf(d.id)
      const middle = (sid?: string) => {
        const rows = sid ? [...document.querySelectorAll<HTMLElement>(`li[data-sec="${sid}"]`)] : []
        if (!rows.length) return null
        return (rows[0].getBoundingClientRect().top + rows[rows.length - 1].getBoundingClientRect().bottom) / 2
      }
      const above = middle(ids[at - 1])
      const below = middle(ids[at + 1])
      if (above !== null && e.clientY < above) moveSection(d.id, -1)
      else if (below !== null && e.clientY > below) moveSection(d.id, 1)
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onContextMenu: (e: React.MouseEvent) => drag.current && e.preventDefault(),
  })

  // The clock time each item starts at, counted from the service start.
  let ran = 0
  const clocks = plan.items.map((item) => {
    if (!/^\d{2}:\d{2}$/.test(plan.time) || item.type === 'header') return ''
    const at = Number(plan.time.slice(0, 2)) * 60 + Number(plan.time.slice(3)) + ran
    ran += Math.max(0, Number(item.minutes) || 0)
    return fmtTime(`${String(Math.floor(at / 60) % 24).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`)
  })

  const groups = roster(plan, db.teams)
  const open = openSpots(groups)

  const mut = (fn: (p: Plan) => void) =>
    update((d) => {
      const p = d.plans.find((x) => x.id === id)
      if (p) fn(p)
    })

  // Saves, then emails whoever has a request that was never sent. People already asked are not emailed again,
  // because the server remembers every request it has sent.
  const askNow = async (personId: string) => {
    const who = db.people.find((x) => x.id === personId)
    const name = fullName(who)
    if (!who?.email) return toast(t('{name} has no email in People, so no request email can be sent.', { name }))
    if ((await flushNow()) !== 'saved')
      return toast(t('{name} is scheduled, but it is not saved yet. The request email goes out once you are back online.', { name }))
    const { data, error } = await supabase.functions.invoke('send-reminders', { body: {} })
    // While requests are on hold, the phone is not notified either.
    if (data?.hold) return toast(t('{name} is scheduled. Requests to serve are on hold, so nothing was sent.', { name }))
    void supabase.functions.invoke('push', { body: { action: 'invite', planId: plan.id } })
    toast(
      !error && data?.status === 'ok' && !data.failed
        ? t('Request emailed to {name}. They can accept or decline from the email.', { name })
        : t('{name} is scheduled, but the email could not be sent now. It will be tried again within the hour.', { name }),
    )
  }

  // The role someone holds when they lead a part of the service.
  const roleFor = (item: { type: string; title: string }) => {
    if (item.type === 'song') return 'Song lead'
    const known: [string, string][] = [['Message', 'Preacher'], ['Sermon', 'Preacher'], ['Closing prayer', 'Closing'], ['Benediction', 'Closing']]
    return known.find(([title]) => item.title === title || item.title === t(title))?.[1] ?? item.title
  }

  // Changing who leads a part: the new person gets a fresh request for it, and the person replaced
  // comes off the schedule for that part. Nobody else is asked again.
  const setLead = (index: number, personId: string) => {
    let added = false
    update((d) => {
      const p = d.plans.find((x) => x.id === id)
      const item = p?.items[index]
      if (!p || !item) return
      const role = roleFor(item)
      const before = item.leadId
      item.leadId = personId || undefined
      const stillLeads = (pid: string) => p.items.some((x) => x.type !== 'header' && x.leadId === pid && roleFor(x) === role)
      if (before && before !== personId && !stillLeads(before))
        p.assignments = p.assignments.filter((a) => !(a.personId === before && a.position === role))
      if (personId && !p.assignments.some((a) => a.personId === personId && a.position === role)) {
        let service = d.teams.find((x) => x.name === 'Service')
        if (!service) d.teams.push((service = { id: uid(), name: 'Service', positions: [] }))
        addServiceRoles(service, [role])
        p.assignments.push({ id: uid(), personId, teamId: service.id, position: role, status: 'pending' })
        added = true
      }
    })
    if (added) void askNow(personId)
  }

  // Putting someone else in a spot is a new request for the new person only.
  const swapPerson = (assignmentId: string, personId: string) => {
    const chosen = db.people.find((x) => x.id === personId)
    if (chosen?.unavailable?.includes(plan.date) && !confirm(t('{name} said they cannot serve on this day. Schedule them anyway?', { name: fullName(chosen) }))) return
    mut((p) => {
      const i = p.assignments.findIndex((a) => a.id === assignmentId)
      if (i < 0) return
      const was = p.assignments[i]
      // The parts of the service this person led in that role pass to the new person too.
      for (const item of p.items) if (item.type !== 'header' && item.leadId === was.personId && roleFor(item) === was.position) item.leadId = personId
      p.assignments[i] = { ...was, id: uid(), personId, status: 'pending' }
    })
    void askNow(personId)
  }

  const move = (index: number, dir: -1 | 1) =>
    mut((p) => {
      const j = index + dir
      if (j < 0 || j >= p.items.length) return
      ;[p.items[index], p.items[j]] = [p.items[j], p.items[index]]
    })

  const duplicate = () => {
    const next = new Date(plan.date + 'T00:00')
    next.setDate(next.getDate() + 7)
    const copyId = uid()
    save('plans', {
      ...plan,
      id: copyId,
      date: ymd(next),
      items: plan.items.map((i) => ({ ...i, id: uid() })),
      assignments: plan.assignments.map((a) => ({ ...a, id: uid(), status: 'pending' as const })),
    })
    location.hash = `#/services/${copyId}/edit`
  }

  const sum = planSummary(plan)
  const days = daysUntil(plan.date, today())
  const att = db.checkins.filter((c) => c.sessionId === plan.id)
  const attCount = (s: string) => att.filter((c) => c.status === s).length
  const when = days === 0 ? t('Today') : days === 1 ? t('Tomorrow') : days > 1 ? t('In {n} days', { n: days }) : t('Past service')
  const myRoles = me ? plan.assignments.filter((a) => a.personId === me.id) : []
  const songCount = plan.items.filter((i) => i.type === 'song' && i.songId).length
  const timing = serviceTiming(plan)
  const total = timing.planned
  const team = rotationTeams(plan, db.teams).find((t) => t.id === teamId)
  const people = [...db.people].filter((p) => p.status !== 'inactive').sort(byName)

  return (
    <div className={edit ? 'plan-edit' : 'view-only'}>
      <Header
        title={plan.title}
        sub={`${fmtDate(plan.date, { weekday: 'short', month: 'short', day: 'numeric' })} · ${planTimes(plan)}${plan.series ? ' · ' + plan.series : ''}`}
      >
        <a className="btn no-print" href="#/services">
          ← {t('All plans')}
        </a>
        <button className="no-print" onClick={() => print()}>
          {t('Print')}
        </button>
        {!edit && <ServiceDay key={plan.id} plan={plan} clocks={clocks} me={me?.id}/>}
        {admin && !edit && (
          <a className="btn primary no-print" href={`#/services/${id}/edit`}>
            {t('Edit plan')}
          </a>
        )}
        <button className="no-print admin-only" onClick={duplicate} title={t('Copy this plan to the following week')}>
          {t('Duplicate')}
        </button>
        <button className="no-print admin-only" onClick={() => setEditing(true)}>
          {t('Edit details')}
        </button>
        {edit && (
          <a className="btn primary no-print" href={`#/services/${id}`}>
            {t('Done')}
          </a>
        )}
      </Header>
      <div className={`card next-up plan-summary${days < 0 ? ' past' : ''}`}>
        <span className="next-date">
          <small>{fmtDate(plan.date, { month: 'short' })}</small>
          <strong>{Number(plan.date.slice(8))}</strong>
          <em>{fmtDate(plan.date, { weekday: 'long' })}</em>
        </span>
        <div className="grow">
          <span className="eyebrow">{when}{edit && <> · {t('Editing. Changes save automatically.')}</>}</span>
          <div className="plan-times">
            <span><small>{t('Starts')}</small><strong>{plan.time ? fmtTime(plan.time) : '—'}</strong></span>
            {plan.callTime && <span><small>{t('Meeting time')}</small><strong>{fmtTime(plan.callTime)}</strong></span>}
            {plan.endTime && <span><small>{t('Ends')}</small><strong>{fmtTime(plan.endTime)}</strong></span>}
            <span><small>{t('Songs')}</small><strong>{songCount}</strong></span>
            <span><small>{t('Length')}</small><strong>{t('{n} min', { n: total })}</strong></span>
          </div>
          {admin && (
            <button className="sm no-print change-time" onClick={() => setEditing(true)}>
              {t('Change date and time')}
            </button>
          )}
          {admin && sum.total > 0 && (
            <span className="staff-meter tall" aria-hidden="true">
              {sum.confirmed > 0 && <i className="ok" style={{ flexGrow: sum.confirmed }} />}
              {sum.pending > 0 && <i className="wait" style={{ flexGrow: sum.pending }} />}
              {sum.declined > 0 && <i className="bad" style={{ flexGrow: sum.declined }} />}
            </span>
          )}
          {admin && <span className="facts-line">
            {sum.confirmed > 0 && <span className="fact ok">{t('{n} confirmed', { n: sum.confirmed })}</span>}
            {sum.pending > 0 && <span className="fact wait">{t('{n} waiting', { n: sum.pending })}</span>}
            {sum.declined > 0 && <span className="fact bad">{t('{n} declined', { n: sum.declined })}</span>}
            {open > 0 && <span className="fact wait">{open === 1 ? t('1 open spot') : t('{n} open spots', { n: open })}</span>}
            {sum.total === 0 && <span className="fact wait">{t('No one scheduled')}</span>}
          </span>}
        </div>
        {!edit && myRoles.map(mine => (
          <div key={mine.id} className="my-part no-print">
            <small>{t('Your role')}</small>
            <strong>{mine.position}</strong>
            <Respond plan={plan} a={mine} />
          </div>
        ))}
      </div>

      <PlanTimes plan={plan} canEdit={admin && edit} />

      <button
        className="team-jump no-print"
        onClick={() => document.getElementById('team-schedule')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      >
        <strong>{t('Team')}</strong>
        <span>
          {t('{n} scheduled', { n: plan.assignments.filter((x) => x.status !== 'declined').length })}
          {open > 0 && <em> · {open === 1 ? t('1 open spot') : t('{n} open spots', { n: open })}</em>}
        </span>
        <span aria-hidden="true">↓</span>
      </button>

      <div className="two-col">
        <div className="card">
          <div className="spread">
            <h2 style={{ margin: 0 }}>{t('Order of service')}</h2>
            <span className="muted small">{t('{n} min total', { n: total })}</span>
          </div>

          {admin && <TimingWarning timing={timing} detailed />}
          {edit && admin && plan.items.some((x) => x.type === 'header') && (
            <p className="muted small no-print drag-hint">{t('Press and hold a section title, then slide it up or down to move the whole section.')}</p>
          )}
          {plan.items.length === 0 ? (
            <Empty>{t('Nothing added yet.')}</Empty>
          ) : (
            <ul className="items" style={{ marginTop: '.75rem' }}>
              {plan.items.map((item, i) => {
                const song = item.type === 'song' ? db.songs.find((s) => s.id === item.songId) : undefined
                const cover = spotifyCover(song?.cover) ?? youtubeThumb(song?.link)
                return (
                <li
                  key={item.id}
                  data-sec={secOf[i]}
                  className={`${item.type === 'header' ? 'header' : item.type === 'song' ? 'song-row' : 'plain-row'} ${tones[i]}${dragId && secOf[i] === dragId ? ' sec-drag' : ''}${edit && admin && item.type === 'header' ? ' can-drag' : ''}`}
                  {...(edit && admin && item.type === 'header' ? sectionDrag(item.id) : {})}
                >
                  {item.type === 'song' &&
                    (cover ? (
                      <img className="song-art" src={cover} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="song-art" aria-hidden="true">♪</span>
                    ))}
                  {clocks[i] && <span className="item-clock">{clocks[i]}</span>}
                  {item.type === 'item' && <span className="item-dot" aria-hidden="true" />}
                  <div className="grow">
                    <div className="item-title">
                      {edit && admin && item.type === 'header' && <span className="grip no-print" aria-hidden="true">⠿</span>}
                      {song?.title || item.title}
                    </div>
                    {edit && admin && item.type === 'header' && (
                      <button className="section-song no-print" onClick={() => setPicking(item.id)}>+ {t('Add song')}</button>
                    )}
                    {item.type === 'song' && !song && (edit && admin
                      ? <button className="section-song no-print" onClick={() => setSlot(item.id)}>{t('Choose the song')}</button>
                      : <div className="muted small">{t('Song not chosen yet')}</div>)}
                    {(song?.key || song?.artist || song?.lead || item.notes || (song && edit && admin)) && (
                      <div className="muted small item-meta">
                        {song && edit && admin ? (
                          <label className="key-edit no-print">
                            {t('Key')}
                            <input
                              value={song.key}
                              maxLength={8}
                              placeholder="—"
                              aria-label={t('Key for {title}', { title: item.title })}
                              title={t('The key your team sings it in. Saved for this song everywhere.')}
                              onChange={(e) =>
                                update((d) => {
                                  const target = d.songs.find((x) => x.id === song.id)
                                  if (target) target.key = e.target.value.trimStart()
                                })
                              }
                            />
                          </label>
                        ) : (
                          song?.key && <span className="key-chip">{t('Key {key}', { key: song.key })}</span>
                        )}
                        {[song?.artist, !item.leadId && song?.lead && t('Lead {name}', { name: song.lead }), !(edit && admin) && item.notes].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {edit && admin && (
                      <input
                        className="item-note no-print"
                        value={item.notes}
                        maxLength={300}
                        placeholder={item.type === 'header' ? t('Notes for this section') : t('Add a note')}
                        aria-label={t('Notes for {title}', { title: item.title })}
                        onChange={(e) => mut((p) => (p.items[i].notes = e.target.value))}
                      />
                    )}
                    {item.type !== 'header' &&
                      (edit && admin ? (
                        <select
                          className="lead-pick no-print"
                          value={item.leadId ?? ''}
                          aria-label={t('Who leads {title}', { title: item.title })}
                          onChange={(e) => setLead(i, e.target.value)}
                        >
                          <option value="">{t('Who leads it?')}</option>
                          {people.map((x) => <option key={x.id} value={x.id}>{fullName(x)}</option>)}
                        </select>
                      ) : (
                        item.leadId && db.people.some((x) => x.id === item.leadId) && (
                          <div className="item-lead">{t('Led by {name}', { name: fullName(db.people.find((x) => x.id === item.leadId)) })}</div>
                        )
                      ))}
                  </div>
                  {song && <span className="no-print song-listen"><a className="listen out lyrics-link" href={song.lyrics ? `#/songs/${song.id}` : lyricsSearch(song)} {...(song.lyrics ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>{t('Lyrics')}</a><SongLink url={song.link} /></span>}
                  {item.type !== 'header' && !(edit && admin) && item.minutes > 0 && <span className="mins-read">{item.minutes}</span>}
                  {item.type !== 'header' && edit && admin && (
                    <input
                      className="mins no-print"
                      type="number"
                      min={0}
                      aria-label={t('Minutes for {title}', { title: item.title })}
                      value={item.minutes}
                      onChange={(e) => mut((p) => (p.items[i].minutes = Math.max(0, Number(e.target.value) || 0)))}
                    />
                  )}
                  {item.type !== 'header' && (edit && admin || item.minutes > 0) && <span className="muted small">{t('min')}</span>}
                  <span className="no-print admin-only row" style={{ gap: 0 }}>
                    <button className="ghost sm" aria-label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="ghost sm" aria-label={t('Move down')} disabled={i === plan.items.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button className="ghost sm danger" aria-label={t('Remove')} onClick={() => mut((p) => p.items.splice(i, 1))}>
                      ✕
                    </button>
                  </span>
                </li>
              )})}
            </ul>
          )}

          <div className="add-bar no-print admin-only">
            <div className="add-choices">
              <span className="label">{t('Add')}</span>
              <button className="primary" onClick={() => setPicking('')}>+ {t('Song')}</button>
              <button className={adding === 'item' ? 'on' : ''} aria-expanded={adding === 'item'} onClick={() => setAdding(adding === 'item' ? '' : 'item')}>+ {t('Item')}</button>
              <button className={adding === 'section' ? 'on' : ''} aria-expanded={adding === 'section'} onClick={() => setAdding(adding === 'section' ? '' : 'section')}>+ {t('Section')}</button>
            </div>
            {adding !== '' && (
              <div className="add-panel">
                <div className="picks">
                  {(adding === 'section' ? SECTIONS : ITEMS).map((name) => (
                    <button
                      key={name}
                      className="pick"
                      // The title is free text from here on, so it is saved in the language the admin picked it in.
                      onClick={() => {
                        const newId = uid()
                        mut((p) => p.items.push({ id: newId, type: adding === 'section' ? 'header' : 'item', title: t(name), minutes: adding === 'section' ? 0 : 5, notes: '' }))
                        if (name === 'Worship' && adding === 'section') setPicking(newId)
                      }}
                    >
                      {t(name)}
                    </button>
                  ))}
                </div>
                <form
                  className="row add-own"
                  onSubmit={(e) => {
                    const f = formData(e)
                    const form = e.currentTarget
                    mut((p) =>
                      p.items.push({
                        id: uid(),
                        type: adding === 'section' ? 'header' : 'item',
                        title: f.title,
                        minutes: adding === 'section' ? 0 : Number(f.minutes) || 0,
                        notes: f.notes ?? '',
                      }),
                    )
                    form.reset()
                  }}
                >
                  <input className="grow" name="title" placeholder={t('Or type your own')} aria-label={t('Or type your own')} required />
                  {adding === 'item' && <input name="notes" placeholder={t('Notes')} style={{ width: '8rem' }} />}
                  {adding === 'item' && <input name="minutes" type="number" min={0} defaultValue={5} style={{ width: '4.5rem' }} aria-label={t('Minutes')} />}
                  <button>{t('Add')}</button>
                </form>
              </div>
            )}
            {admin && edit && picking !== null && <SongPicker planId={id} sectionId={picking} onClose={() => setPicking(null)} />}
            {admin && edit && slot && <SongPicker planId={id} sectionId="" slotId={slot} onClose={() => setSlot('')} />}
          </div>
        </div>

        <div className="card" id="team-schedule">
          <div className="spread">
            <h2 style={{ margin: 0 }}>{t('Team schedule')}</h2>
            {groups.length > 0 && (
              <span className={`badge ${open ? 'pending' : 'confirmed'}`}>
                {open ? (open === 1 ? t('1 open spot') : t('{n} open spots', { n: open })) : t('Required roles covered')}
              </span>
            )}
          </div>
          {edit && admin && <RequiredRoles plan={plan} teams={db.teams} onChange={roles=>mut(p=>{p.requiredRoles=roles})} />}
          {groups.length === 0 ? (
            <>
              <Empty>{t('No one scheduled yet.')}</Empty>
              {db.teams.length === 0 && (
                <p className="muted small no-print admin-only">
                  {t('Add teams and their roles under Services to see open spots here.')}
                </p>
              )}
            </>
          ) : (
            groups.map((g) => (
              <div key={g.teamId} className="roster-team">
                <div className="label">{g.name || t('Team')}</div>
                <ul className="items">
                  {g.slots.map((slot) => (
                    <li key={slot.position} className={`wrap roster-slot ${slot.open ? 'open' : ''}`}>
                      <span className="role">{slot.position}</span>
                      <div className="grow stack" style={{ gap: '.35rem' }}>
                        {slot.people.map((a) => {
                          const i = plan.assignments.indexOf(a)
                          const who = db.people.find((p) => p.id === a.personId)
                          return (
                            <div key={a.id} className={`row roster-person ${a.status}`}>
                              <Avatar name={fullName(who)} photo={who?.photo} />
                              <strong className="grow">{fullName(who)}</strong>
                              {!edit && me && a.personId === me.id ? (
                                <Respond plan={plan} a={a} />
                              ) : (
                                <button
                                  className={`badge ${a.status}`}
                                  title={t('Click to change status')}
                                  onClick={() => mut((p) => (p.assignments[i].status = NEXT_STATUS[a.status]))}
                                >
                                  {t(STATUS_LABEL[a.status] ?? a.status)}
                                </button>
                              )}
                              {edit && admin && (
                                <select
                                  className="swap-pick no-print"
                                  value=""
                                  aria-label={t('Replace {name} with someone else', { name: fullName(who) })}
                                  onChange={(e) => e.target.value && swapPerson(a.id, e.target.value)}
                                >
                                  <option value="">{t('Change')}</option>
                                  {people.filter((x) => x.id !== a.personId).map((x) => <option key={x.id} value={x.id}>{fullName(x)}</option>)}
                                </select>
                              )}
                              <button className="ghost sm danger no-print admin-only" aria-label={t('Remove')} onClick={() => mut((p) => p.assignments.splice(i, 1))}>
                                ✕
                              </button>
                            </div>
                          )
                        })}
                        {slot.open && (
                          <div className="row open-spot">
                            <span className="grow">{slot.people.length ? t('Needs a replacement') : t('Open spot')}</span>
                            {edit && g.teamId && (
                              <button
                                className="sm no-print admin-only"
                                onClick={() => {
                                  setTeamId(g.teamId)
                                  setPosition(slot.position)
                                  document.getElementById('schedule-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                                }}
                              >
                                {t('Fill')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}

          {db.teams.length === 0 || people.length === 0 ? (
            <p className="muted small no-print admin-only">{t('Add people and teams first, then schedule them here.')}</p>
          ) : (
            <form
              id="schedule-form"
              className="stack no-print admin-only schedule-form"
              style={{ gap: '.5rem', marginTop: '1rem' }}
              onSubmit={(e) => {
                const f = formData(e)
                const chosen = db.people.find((x) => x.id === f.personId)
                if (chosen?.unavailable?.includes(plan.date) && !confirm(t('{name} said they cannot serve on this day. Schedule them anyway?', { name: fullName(chosen) }))) return
                mut((p) =>
                  p.assignments.push({ id: uid(), personId: f.personId, teamId: f.teamId, position: f.position, status: 'pending' }),
                )
                // Save first, then send the "asked to serve" email straight away (not at the next hourly run).
                void askNow(f.personId)
              }}
            >
              <div className="label">{t('Schedule someone')}</div>
              <select name="personId" required aria-label={t('Person')} defaultValue="">
                <option value="" disabled>
                  {t('Choose a person…')}
                </option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                    {partOf(p) && ` · ${partOf(p)}`}
                    {p.unavailable?.includes(plan.date) && ` — ${t('unavailable')}`}
                  </option>
                ))}
              </select>
              <div className="row">
                <select className="grow" name="teamId" required aria-label={t('Team')} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="" disabled>
                    {t('Team…')}
                  </option>
                  {rotationTeams(plan, db.teams).map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </select>
                {team && team.positions.length > 0 ? (
                  <select className="grow" name="position" aria-label={t('Position')} key={team.id + position} defaultValue={team.positions.includes(position) ? position : undefined}>
                    {team.positions.map((pos) => (
                      <option key={pos}>{pos}</option>
                    ))}
                  </select>
                ) : (
                  <input className="grow" name="position" placeholder={t('Position')} required />
                )}
              </div>
              <button className="primary">{t('Schedule')}</button>
            </form>
          )}
          <p className="muted small no-print admin-only" style={{ marginTop: '.75rem' }}>
            {t('Click a status badge to cycle pending → confirmed → declined.')}
          </p>
        </div>
      </div>

      {admin && <PlanHistory planId={plan.id} />}

      <div className="card no-print plan-attendance">
        <div className="grow">
          <span className="eyebrow">{t('Attendance')}</span>
          {att.length === 0 ? (
            <p>{days > 0 ? t('Take it on the day. Each service keeps its own attendance.') : t('Not taken yet for this service.')}</p>
          ) : (
            <span className="facts-line">
              <span className="fact ok">{t('{n} on time', { n: attCount('present') })}</span>
              {attCount('late') > 0 && <span className="fact wait">{t('{n} late', { n: attCount('late') })}</span>}
              {attCount('absent') > 0 && <span className="fact bad">{t('{n} absent', { n: attCount('absent') })}</span>}
              {attCount('excused') > 0 && <span className="fact">{t('{n} excused', { n: attCount('excused') })}</span>}
            </span>
          )}
        </div>
        <a className={admin && att.length === 0 && days <= 0 ? 'btn primary' : 'btn'} href={`#/checkins/${id}`}>
          {admin ? (att.length ? t('Update attendance') : t('Take attendance')) : t('See attendance')}
        </a>
      </div>

      {admin && (
        <p className="no-print plan-danger">
          <button className="ghost sm danger" onClick={() => (setDelError(''), setDeleting(true))}>{t('Delete this service')}</button>
        </p>
      )}

      {deleting && (
        <Modal title={t('Delete this service')} onClose={() => !delBusy && setDeleting(false)}>
          <form
            className="stack"
            onSubmit={async (e) => {
              const pw = formData(e).deletePassword
              setDelBusy(true)
              setDelError('')
              // The server checks the password; it is not stored anywhere in the app.
              const { data, error } = await supabase.rpc('check_delete_password', { pw })
              setDelBusy(false)
              if (error) return setDelError(t('Could not check the password. You need to be online.'))
              if (data !== true) return setDelError(t('That is not the delete password.'))
              remove('plans', plan.id)
              toast(t('“{title}” was deleted.', { title: plan.title }))
              location.hash = '#/services'
            }}
          >
            <p className="notice bad">
              {t('This deletes “{title}” on {date}, with its order of service and schedule, for everyone.', { title: plan.title, date: fmtDate(plan.date, { weekday: 'short', month: 'short', day: 'numeric' }) })}
            </p>
            <Field label={t('Delete password')}>
              <input name="deletePassword" type="password" autoComplete="off" required autoFocus />
            </Field>
            {delError && <p className="notice bad" role="alert">{delError}</p>}
            <div className="row">
              <button className="danger" disabled={delBusy}>{delBusy ? t('Checking…') : t('Delete service')}</button>
              <button type="button" className="ghost" onClick={() => setDeleting(false)}>{t('Cancel')}</button>
            </div>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title={t('Edit plan details')} onClose={() => setEditing(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              mut((p) => Object.assign(p, { title: f.title, date: f.date, time: f.time, endTime: f.endTime, callTime: f.callTime, series: f.series }))
              setEditing(false)
            }}
          >
            <div className="full">
              <Field label={t('Title')}>
                <input name="title" defaultValue={plan.title} required />
              </Field>
            </div>
            <Field label={t('Date')}>
              <input name="date" type="date" defaultValue={plan.date} required />
            </Field>
            <Field label={t('Starts (leave empty if not decided)')}>
              <input name="time" type="time" defaultValue={plan.time} />
            </Field>
            <Field label={t('Ends (optional)')}>
              <input name="endTime" type="time" defaultValue={plan.endTime} />
            </Field>
            <Field label={t('Meeting time')}>
              <input name="callTime" type="time" defaultValue={plan.callTime} />
            </Field>
            <div className="full">
              <Field label={t('Series')}>
                <input name="series" defaultValue={plan.series} />
              </Field>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setEditing(false)
                  setDeleting(true)
                }}
              >
                {t('Delete plan')}
              </button>
              <button className="primary">{t('Save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
