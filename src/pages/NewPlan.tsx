import RequiredRoles from './RequiredRoles'
import { addServiceRoles } from '../logic/roster'
import { useEffect, useState } from 'react'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { flushNow, uid, update, useDB } from '../store'
import type { Assignment, Plan, PlanItem, Song } from '../types'
import { Field, Modal, byName, fullName, toast, today } from '../ui'

/** Additional roles that belong to no music team. They live in a team called "Service". */
const SERVICE_TEAM = 'Service'
const SERVICE_ROLES = ['Prayer', 'Scripture Reading', 'Preacher', 'Altar call', 'Announcements', 'Offering', 'Closing']
/** The role that leads each part of the usual order. The preacher is the one who shares the message. */
const HINTS: Record<string, string> = { Preacher: 'Shares the message' }

interface Row {
  key: string
  /** Empty = the Service team. */
  teamId: string
  position: string
  personId: string
  custom?: boolean
}

const addMinutes = (time: string, n: number) => {
  const total = (((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + n) % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
const asDate = (iso: string) => new Date(`${iso}T12:00:00`)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const shiftDate = (day: string, n: number) => { const d = asDate(day); d.setDate(d.getDate() + n); return iso(d) }
const daysApart = (from: string, to: string) => Math.round((asDate(to).getTime() - asDate(from).getTime()) / 86400000)
/** The next day, today included, that falls on the same weekday as the given date. */
const nextSameWeekday = (day: string) => shiftDate(today(), (asDate(day).getDay() - asDate(today()).getDay() + 7) % 7)
const weekday = (day: string) => asDate(day).toLocaleDateString(undefined, { weekday: 'short' })
const clock = (time: string) => new Date(`2000-01-01T${time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const minutesBetween = (a: string, b: string) => {
  const m = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5))
  return a && b && m(b) > m(a) ? m(b) - m(a) : 120
}

/**
 * The usual order of a service, sized to its length (two hours unless the times say otherwise).
 * The sermon takes up whatever a longer or shorter service adds or removes.
 */
export function usualOrder(minutes: number, songs: { song: Song; leadId: string }[], who: Record<string, string>): PlanItem[] {
  const mk = (type: PlanItem['type'], title: string, mins = 0, leadId = '', songId?: string): PlanItem =>
    ({ id: uid(), type, title, minutes: mins, notes: '', ...(leadId ? { leadId } : {}), ...(songId ? { songId } : {}) })
  const worship = 30
  const perSong = songs.length ? Math.max(4, Math.round(worship / songs.length)) : 0
  const sung = perSong * songs.length
  const fixed = 5 + 5 + 5 + 10 + 5 + 5 + 10 + 5 + (songs.length ? sung : worship)
  // This church's order: pre-service, prayer, worship, message, response, announcements, closing.
  return [
    mk('header', t('Pre-Service')),
    mk('item', t('Countdown'), 5),
    mk('header', t('Prayer')),
    mk('item', t('Prayer'), 5, who.Prayer),
    mk('header', t('Worship')),
    mk('item', t('Call to Worship'), 5),
    ...(songs.length ? songs.map((s) => mk('song', s.song.title, perSong, s.leadId, s.song.id)) : [mk('item', t('Praise and worship'), worship)]),
    mk('header', t('Message')),
    mk('item', t('Scripture Reading'), 5, who['Scripture Reading']),
    mk('item', t('Message'), Math.max(10, minutes - fixed), who.Preacher),
    mk('header', t('Response')),
    mk('item', t('Altar call'), 10, who['Altar call']),
    mk('header', t('Announcements')),
    mk('item', t('Announcements'), 10, who.Announcements),
    mk('item', t('Offering'), 5, who.Offering),
    mk('header', t('Closing')),
    mk('item', t('Closing prayer'), 5, who.Closing),
  ]
}

/** New service: date and times, who serves, songs, and the usual order. Creating it sends the requests. */
export default function NewPlan({ onClose }: { onClose: () => void }) {
  const db = useDB()
  const [title, setTitle] = useState(t('Sunday Worship'))
  const [date, setDate] = useState(today())
  const [time, setTime] = useState('09:00')
  const [endTime, setEndTime] = useState('11:00')
  const [endTouched, setEndTouched] = useState(false)
  const [callTime, setCallTime] = useState('')
  const [rehDate, setRehDate] = useState('')
  const [rehTime, setRehTime] = useState('')
  const [order, setOrder] = useState(true)
  const [songIds, setSongIds] = useState<string[]>([])
  const [songLead, setSongLead] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [requiredRoles, setRequiredRoles] = useState<NonNullable<Plan['requiredRoles']>>({})
  const [like, setLike] = useState('')
  const [open, setOpen] = useState<string[]>([''])
  const [songQ, setSongQ] = useState('')
  // While the scheduled release of requests has not happened, creating a plan emails and notifies nobody.
  const [hold, setHold] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void supabase.rpc('mail_controls', { action: 'list', target: null }).then(({ data }) => {
      const job = (data as { jobs?: { name: string; due: string; done: string | null; paused: boolean }[] } | null)?.jobs?.find((x) => x.name === 'requests')
      if (alive && job && (!job.done || job.paused))
        setHold(job.done ? '' : new Date(job.due).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))
    })
    return () => { alive = false }
  }, [])
  const serviceTeam = db.teams.find((x) => x.name === SERVICE_TEAM)
  // A role starts with the person who usually takes it (the preacher, say), when the team names one.
  const usually = (team: typeof serviceTeam, position: string) => {
    const id = team?.usual?.[position]
    return id && db.people.some((x) => x.id === id && x.status === 'member') ? id : ''
  }
  const [rows, setRows] = useState<Row[]>(() => [
    ...[...new Set([...SERVICE_ROLES, ...(serviceTeam?.positions ?? [])])].map((position) => ({ key: uid(), teamId: '', position, personId: usually(serviceTeam, position) })),
    ...db.teams.filter((x) => x.name !== SERVICE_TEAM).flatMap((team) => {
      const filled = team.positions.map((position) => ({ key: uid(), teamId: team.id, position, personId: usually(team, position) }))
      if (!/^vocal/i.test(team.name.trim())) return filled
      // Every singer is scheduled on every service; they decline for themselves if they need a rest.
      // Each takes the part they last sang, and anyone left over shares a part (two tenors, say).
      const singers = db.people.filter((x) => x.status === 'member' && db.groups.some((g) => /^singer/i.test(g.name.trim()) && g.memberIds.includes(x.id)))
      const lastPart = (id: string) =>
        [...db.plans].sort((a, b) => b.date.localeCompare(a.date))
          .flatMap((pl) => pl.assignments.filter((a) => a.personId === id && a.teamId === team.id && team.positions.includes(a.position)))[0]?.position ?? ''
      const left = singers.filter((x) => !filled.some((r) => r.personId === x.id))
      for (const row of filled) {
        if (row.personId) continue
        const i = left.findIndex((x) => lastPart(x.id) === row.position)
        if (i >= 0) row.personId = left.splice(i, 1)[0].id
      }
      for (const row of filled) if (!row.personId && left.length && !left.some((x) => lastPart(x.id))) row.personId = left.shift()!.id
      return [...filled, ...left.map((x) => ({ key: uid(), teamId: team.id, position: lastPart(x.id) || team.positions[team.positions.length - 1] || '', personId: x.id }))]
    }),
  ])

  const people = db.people.filter((p) => p.status === 'member').sort(byName)
  const teamName = (id: string) => (id ? db.teams.find((x) => x.id === id)?.name ?? '' : t(SERVICE_TEAM))
  const set = (key: string, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const chosen = rows.filter((r) => r.personId && r.position.trim())
  const songs = songIds.map((id) => db.songs.find((s) => s.id === id)).filter((s): s is Song => !!s)
  const library = db.songs.filter((s) => !songIds.includes(s.id)).sort((a, b) => a.title.localeCompare(b.title))
  const songNeedle = songQ.trim().toLowerCase()
  const found = songNeedle ? library.filter((s) => `${s.title} ${s.artist ?? ''} ${s.author}`.toLowerCase().includes(songNeedle)).slice(0, 6) : []
  const asked = [...new Set([...chosen.map((r) => r.personId), ...songIds.map((id) => songLead[id]).filter(Boolean)])]
  const withEmail = asked.filter((pid) => db.people.find((p) => p.id === pid)?.email).length

  // The services this church already runs, most used first: one tap fills title, times and the next date.
  const presets = Object.values(
    db.plans.reduce<Record<string, { plan: Plan; n: number }>>((m, x) => {
      const k = x.title.trim()
      if (!k) return m
      m[k] = { plan: !m[k] || x.date > m[k].plan.date ? x : m[k].plan, n: (m[k]?.n ?? 0) + 1 }
      return m
    }, {}),
  ).sort((x, y) => y.n - x.n).slice(0, 4).map((x) => x.plan)
  const last = db.plans.find((x) => x.id === like)
  const usePreset = (x: Plan) => {
    // The next free day of that weekday: skip the weeks where this service is already planned.
    let next = nextSameWeekday(x.date)
    for (let i = 0; i < 104 && db.plans.some((y) => y.date === next && y.title.trim() === x.title.trim()); i++) next = shiftDate(next, 7)
    // Keep the microphone layout when reusing a Sunday plan, without changing other teams.
    const micId = x.micTeam ?? last?.micTeam
    if (micId && x.micTeam !== last?.micTeam) {
      const positions = x.micTeam ? Array.from({length:6}, (_,i) => 'Mic '+(i+1))
        : db.teams.find(team=>team.id===micId)?.positions ?? []
      setRows(previous => {
        const current = previous.filter(row=>row.teamId===micId)
        const next = positions.map(position=> current.find(row=>row.position===position) ??
          {key:uid(),teamId:micId,position,personId:''})
        const extra = current.filter(row=>row.personId && !positions.includes(row.position))
        return [...previous.filter(row=>row.teamId!==micId), ...next, ...extra]
      })
    }
    setLike(x.id)
    setTitle(x.title)
    setDate(next)
    setTime(x.time)
    setEndTime(x.endTime || (x.time ? addMinutes(x.time, 120) : ''))
    setEndTouched(!!x.endTime)
    setRequiredRoles(x.requiredRoles ?? {})
    setCallTime(x.callTime ?? '')
    const reh = x.times?.find((y) => y.date && y.date <= x.date)
    setRehDate(reh ? shiftDate(next, daysApart(x.date, reh.date)) : '')
    setRehTime(reh?.start ?? '')
  }
  // Puts the people who served last time back in the same roles. Nothing is sent until the plan is created.
  const sameTeam = () => {
    if (!last) return
    const serviceId = serviceTeam?.id
    const next = rows.map((r) => ({ ...r, personId: '' }))
    for (const a of last.assignments) {
      if (a.status === 'declined' || a.position === 'Song lead' || !db.people.some((x) => x.id === a.personId && x.status === 'member')) continue
      const teamId = a.teamId === serviceId ? '' : a.teamId
      if (teamId && !db.teams.some((x) => x.id === teamId)) continue
      const free = next.find((r) => r.teamId === teamId && r.position === a.position && !r.personId)
      if (free) free.personId = a.personId
      else next.splice(next.map((r) => r.teamId).lastIndexOf(teamId) + 1, 0, { key: uid(), teamId, position: a.position, personId: a.personId })
    }
    setRows(next)
    setOpen([...new Set(next.filter((r) => r.personId).map((r) => r.teamId))])
  }
  const groupIds = [...new Set(rows.map((r) => r.teamId))]
  const away = asked.map((pid) => db.people.find((x) => x.id === pid)).filter((x) => x?.unavailable?.includes(date)).map((x) => fullName(x))
  const sameDay = db.plans.filter((x) => x.date === date)

  const create = async () => {
    if (busy) return
    const id = uid()
    const who: Record<string, string> = {}
    for (const role of SERVICE_ROLES) who[role] = rows.find((r) => r.position === role && r.personId)?.personId ?? ''
    const picked = songs.map((song) => ({ song, leadId: songLead[song.id] ?? '' }))
    // Someone who only leads a song is asked to serve too, as "Song lead".
    const songOnly = [...new Set(picked.map((s) => s.leadId).filter((pid) => pid && !chosen.some((r) => r.personId === pid)))]
    update((d) => {
      // The Service team holds Preacher, Prayer, Announcements and any role typed in here.
      let service = d.teams.find((x) => x.name === SERVICE_TEAM)
      const needed = [...new Set([...SERVICE_ROLES, ...chosen.filter((r) => !r.teamId).map((r) => r.position.trim())])]
      const extra: Assignment[] = songOnly.map((personId) => ({ id: uid(), personId, teamId: '', position: 'Song lead', status: 'pending' }))
      if (!service) d.teams.push((service = { id: uid(), name: SERVICE_TEAM, positions: needed }))
      else addServiceRoles(service, needed)
      const assignments: Assignment[] = chosen.map((r) => ({ id: uid(), personId: r.personId, teamId: r.teamId || service!.id, position: r.position.trim(), status: 'pending' }))
      const plan: Plan = {
        id, date, time, endTime, callTime, requiredRoles, micTeam:last?.micTeam, title: title.trim(), series: '',
        items: order
          ? usualOrder(minutesBetween(time, endTime), picked, who)
          : picked.map((s) => ({ id: uid(), type: 'song' as const, title: s.song.title, songId: s.song.id, minutes: 5, notes: '', ...(s.leadId ? { leadId: s.leadId } : {}) })),
        assignments: [...assignments, ...extra.map((a) => ({ ...a, teamId: service!.id }))],
        times: rehDate ? [{ id: uid(), label: t('Rehearsal'), date: rehDate, start: rehTime, end: '' }] : [],
      }
      d.plans.push(plan)
    })
    setBusy(true)
    const saved = (await flushNow()) === 'saved'
    if (saved && (chosen.length || songOnly.length)) {
      if (hold === null) void supabase.functions.invoke('push', { body: { action: 'invite', planId: id } })
      const { data, error } = await supabase.functions.invoke('send-reminders', { body: {} })
      toast(
        hold !== null || data?.hold
          ? t('Plan created. Requests to serve are on hold, so nobody was emailed.')
          : error || data?.status !== 'ok'
          ? t('Plan created, but the request emails could not be sent now. They will be tried again within the hour.')
          : withEmail === 0
            ? t('Plan created. Nobody chosen has an email in People, so no request was sent.')
            : withEmail === 1
              ? t('Plan created. 1 person was emailed a request to serve.')
              : t('Plan created. {n} people were emailed a request to serve.', { n: withEmail }),
      )
    } else if (!saved) toast(t('Plan created on this device. It is not saved yet: requests go out once you are back online.'))
    location.hash = `#/services/${id}/edit`
  }

  return (
    <Modal title={t('New service plan')} onClose={() => !busy && onClose()}>
      <form
        className="form new-plan"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        {presets.length > 0 && (
          <div className="full plan-presets">
            <span className="label">{t('Like a past service')}</span>
            <div className="preset-row">
              {presets.map((x) => (
                <button type="button" key={x.id} className={like === x.id ? 'chip on' : 'chip'} onClick={() => usePreset(x)}>
                  <strong>{x.title}</strong>
                  <small>{[weekday(x.date), x.time && clock(x.time)].filter(Boolean).join(' · ')}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="full">
          <Field label={t('Title')}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
          </Field>
        </div>
        <Field label={t('Date')}>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label={t('Meeting time')}>
          <input type="time" value={callTime} onChange={(e) => setCallTime(e.target.value)} />
        </Field>
        <Field label={t('Starts')}>
          <input
            type="time"
            value={time}
            onChange={(e) => {
              setTime(e.target.value)
              // Services last two hours unless the end is set by hand.
              if (!endTouched && e.target.value) setEndTime(addMinutes(e.target.value, 120))
            }}
          />
        </Field>
        <Field label={t('Ends')}>
          <input type="time" value={endTime} onChange={(e) => (setEndTime(e.target.value), setEndTouched(true))} />
        </Field>
        <>
            <Field label={t('Rehearsal day')}>
              <input type="date" value={rehDate} max={date} onChange={(e) => setRehDate(e.target.value)} />
            </Field>
            <Field label={t('Rehearsal time')}>
              <input type="time" value={rehTime} disabled={!rehDate} onChange={(e) => setRehTime(e.target.value)} />
            </Field>
        </>
        {sameDay.length > 0 && (
          <p className="full notice">{t('Already planned that day: {list}.', { list: sameDay.map((x) => [x.title, x.time && clock(x.time)].filter(Boolean).join(' ')).join(', ') })}</p>
        )}

        <div className="full new-plan-part">
          <div className="part-head">
            <span className="eyebrow">{t('Who serves')}</span>
            {last && last.assignments.some((x) => x.status !== 'declined') && (
              <button type="button" className="ghost sm" onClick={sameTeam}>{t('Same team as last time')}</button>
            )}
          </div>
          <RequiredRoles plan={{assignments:[],requiredRoles,micTeam:last?.micTeam}} teams={db.teams} onChange={setRequiredRoles} />
          {groupIds.map((teamId) => {
            const list = rows.filter((r) => r.teamId === teamId)
            const n = list.filter((r) => r.personId).length
            return (
              <details key={teamId || 'service'} className="role-fold" open={open.includes(teamId)} onToggle={(e) => {
                const isOpen = (e.currentTarget as HTMLDetailsElement).open
                setOpen((o) => (isOpen ? [...new Set([...o, teamId])] : o.filter((x) => x !== teamId)))
              }}>
                <summary>
                  <strong>{teamName(teamId)}</strong>
                  <span className={n ? 'fact ok' : 'fact'}>{n ? t('{n} of {m} chosen', { n, m: list.length }) : list.length === 1 ? t('1 role') : t('{m} roles', { m: list.length })}</span>
                </summary>
                <div className="role-grid">
                  {list.map((r) => (
                    <div key={r.key} className="role-row">
                      {r.custom ? (
                        <input value={r.position} placeholder={t('Role')} aria-label={t('Role')} maxLength={40} onChange={(e) => set(r.key, { position: e.target.value })} />
                      ) : (
                        <span className="role-name">{t(r.position)}{HINTS[r.position] && <small>{t(HINTS[r.position])}</small>}</span>
                      )}
                      <select value={r.personId} aria-label={t('Person for {role}', { role: r.position })} onChange={(e) => set(r.key, { personId: e.target.value })}>
                        <option value="">{t('Nobody yet')}</option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {fullName(p)}
                            {p.unavailable?.includes(date) ? ` — ${t('unavailable')}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </details>
            )
          })}
          {away.length > 0 && (
            <p className="notice bad">{t('Said they cannot serve that day: {names}.', { names: away.join(', ') })}</p>
          )}
          <select
            className="add-role"
            value=""
            aria-label={t('Add a role')}
            onChange={(e) => {
              const v = e.target.value
              if (!v) return
              setOpen((o) => [...new Set([...o, v === 'other' ? '' : v.split('|')[0]])])
              if (v === 'other') return setRows((list) => [{ key: uid(), teamId: '', position: '', personId: '', custom: true }, ...list])
              const [teamId, position] = v.split('|')
              // A second Alto, a second guitar: the new line goes right after the last one of that team.
              setRows((list) => {
                const at = list.map((r) => r.teamId).lastIndexOf(teamId)
                const next = [...list]
                next.splice(at + 1, 0, { key: uid(), teamId, position, personId: '' })
                return next
              })
            }}
          >
            <option value="">+ {t('Add a role')}</option>
            {db.teams.filter((x) => x.name !== SERVICE_TEAM).map((team) => (
              <optgroup key={team.id} label={team.name}>
                {team.positions.map((p) => <option key={p} value={`${team.id}|${p}`}>{p}</option>)}
              </optgroup>
            ))}
            <option value="other">{t('Another role…')}</option>
          </select>
        </div>

        <div className="full new-plan-part">
          <span className="eyebrow">{t('Songs')}</span>
          {songs.length > 0 && (
            <ol className="picked-songs">
              {songs.map((s) => (
                <li key={s.id}>
                  <span className="grow">{s.title}{s.key && <small> · {t('Key {key}', { key: s.key })}</small>}</span>
                  <select value={songLead[s.id] ?? ''} aria-label={t('Who leads {title}', { title: s.title })} onChange={(e) => setSongLead((m) => ({ ...m, [s.id]: e.target.value }))}>
                    <option value="">{t('Who leads it?')}</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
                  </select>
                  <button type="button" className="ghost sm" aria-label={t('Remove')} onClick={() => setSongIds((ids) => ids.filter((x) => x !== s.id))}>✕</button>
                </li>
              ))}
            </ol>
          )}
          <input type="search" value={songQ} placeholder={t('Search a song to add')} aria-label={t('Add a song')} onChange={(e) => setSongQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              // Enter adds the first match; it must not create the plan.
              e.preventDefault()
              if (found[0]) { setSongIds((ids) => [...ids, found[0].id]); setSongQ('') }
            }} />
          {songNeedle && (
            <ul className="song-found">
              {found.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => { setSongIds((ids) => [...ids, s.id]); setSongQ('') }}>
                    <strong>{s.title}</strong>
                    {s.artist && <small>{s.artist}</small>}
                    <span aria-hidden="true">+</span>
                  </button>
                </li>
              ))}
              {found.length === 0 && <li className="muted small">{t('No matches.')}</li>}
            </ul>
          )}
        </div>

        <label className="full check-line">
          <input type="checkbox" checked={order} onChange={(e) => setOrder(e.target.checked)} />
          <span>{t('Start with the usual order of service. You can change anything afterwards.')}</span>
        </label>

        <div className="form-actions">
          <span className="muted small">
            {asked.length === 0 ? t('Nobody is asked yet.') : hold !== null ? (hold ? t('Requests to serve are on hold until {when}. Nobody is emailed before then.', { when: hold }) : t('Requests to serve are paused. Nobody is emailed.')) : withEmail === 0 ? t('Nobody chosen has an email yet, so no request can be sent.') : withEmail === 1 ? t('1 person will be emailed a request.') : t('{n} people will be emailed a request.', { n: withEmail })}
          </span>
          <button className="primary" disabled={busy}>{busy ? t('Creating…') : asked.length && hold === null ? t('Create and send requests') : t('Create plan')}</button>
        </div>
      </form>
    </Modal>
  )
}
