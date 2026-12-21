import { useState } from 'react'
import { supabase } from '../cloud'
import { t } from '../i18n'
import { flushNow, uid, update, useDB } from '../store'
import type { Assignment, Plan, PlanItem, Song } from '../types'
import { Field, Modal, byName, fullName, toast, today } from '../ui'

/** Roles every service needs that belong to no music team. They live in a team called "Service". */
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
  const serviceTeam = db.teams.find((x) => x.name === SERVICE_TEAM)
  const [rows, setRows] = useState<Row[]>(() => [
    ...[...new Set([...SERVICE_ROLES, ...(serviceTeam?.positions ?? [])])].map((position) => ({ key: uid(), teamId: '', position, personId: '' })),
    ...db.teams.filter((x) => x.name !== SERVICE_TEAM).flatMap((team) => team.positions.map((position) => ({ key: uid(), teamId: team.id, position, personId: '' }))),
  ])

  const people = db.people.filter((p) => p.status === 'member').sort(byName)
  const teamName = (id: string) => (id ? db.teams.find((x) => x.id === id)?.name ?? '' : t(SERVICE_TEAM))
  const set = (key: string, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const chosen = rows.filter((r) => r.personId && r.position.trim())
  const songs = songIds.map((id) => db.songs.find((s) => s.id === id)).filter((s): s is Song => !!s)
  const library = db.songs.filter((s) => !songIds.includes(s.id)).sort((a, b) => a.title.localeCompare(b.title))
  const asked = [...new Set([...chosen.map((r) => r.personId), ...songIds.map((id) => songLead[id]).filter(Boolean)])]
  const withEmail = asked.filter((pid) => db.people.find((p) => p.id === pid)?.email).length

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
      else service.positions = [...new Set([...service.positions, ...needed])]
      const assignments: Assignment[] = chosen.map((r) => ({ id: uid(), personId: r.personId, teamId: r.teamId || service!.id, position: r.position.trim(), status: 'pending' }))
      const plan: Plan = {
        id, date, time, endTime, callTime, title: title.trim(), series: '',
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
      void supabase.functions.invoke('push', { body: { action: 'invite', planId: id } })
      const { data, error } = await supabase.functions.invoke('send-reminders', { body: {} })
      toast(
        error || data?.status !== 'ok'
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
        <div className="full">
          <Field label={t('Title')}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
          </Field>
        </div>
        <Field label={t('Date')}>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label={t('Call time for the team (optional)')}>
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
        <Field label={t('Rehearsal day (optional)')}>
          <input type="date" value={rehDate} max={date} onChange={(e) => setRehDate(e.target.value)} />
        </Field>
        <Field label={t('Rehearsal time')}>
          <input type="time" value={rehTime} disabled={!rehDate} onChange={(e) => setRehTime(e.target.value)} />
        </Field>

        <div className="full new-plan-part">
          <span className="eyebrow">{t('Who serves')}</span>
          <p className="muted small">{t('Choose a person for each role you already know. Leave the rest for later.')}</p>
          <div className="role-grid">
            {rows.map((r, i) => {
              const first = i === 0 || rows[i - 1].teamId !== r.teamId
              return (
                <div key={r.key} className={first ? 'role-row first' : 'role-row'}>
                  {first && <strong className="role-team">{teamName(r.teamId)}</strong>}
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
              )
            })}
          </div>
          <select
            className="add-role"
            value=""
            aria-label={t('Add a role')}
            onChange={(e) => {
              const v = e.target.value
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
          <select value="" aria-label={t('Add a song')} onChange={(e) => e.target.value && setSongIds((ids) => [...ids, e.target.value])}>
            <option value="">+ {t('Add a song')}</option>
            {library.map((s) => (
              <option key={s.id} value={s.id}>{s.title}{s.artist ? ` · ${s.artist}` : ''}</option>
            ))}
          </select>
        </div>

        <label className="full check-line">
          <input type="checkbox" checked={order} onChange={(e) => setOrder(e.target.checked)} />
          <span>{t('Start with the usual order of service. You can change anything afterwards.')}</span>
        </label>

        <div className="form-actions">
          <span className="muted small">
            {asked.length === 0 ? t('Nobody is asked yet.') : withEmail === 0 ? t('Nobody chosen has an email yet, so no request can be sent.') : withEmail === 1 ? t('1 person will be emailed a request.') : t('{n} people will be emailed a request.', { n: withEmail })}
          </span>
          <button className="primary" disabled={busy}>{busy ? t('Creating…') : asked.length ? t('Create and send requests') : t('Create plan')}</button>
        </div>
      </form>
    </Modal>
  )
}
