import { useState } from 'react'
import { t } from '../i18n'
import { useIsAdmin } from '../auth'
import { supabase } from '../cloud'
import { Respond, useMe } from './Mine'
import SongPicker from './SongPicker'
import { remove, save, uid, update, useDB } from '../store'
import type { AssignmentStatus, Plan } from '../types'
import { spotifyCover } from '../logic/song'
import { Avatar, Empty, Field, Header, Modal, byName, fmtDate, formData, fullName, ymd, toast, planTimes, SongLink, partOf } from '../ui'

// Section names most churches use to break up a service; anything else can be typed in.
const SECTIONS = ['Pre-Service', 'Worship', 'Welcome', 'Announcements', 'Offering', 'Message', 'Response', 'Communion', 'Closing', 'Post-Service']
const ITEMS = ['Countdown', 'Call to Worship', 'Welcome', 'Announcements', 'Prayer', 'Scripture Reading', 'Offering', 'Sermon', 'Communion', 'Baptism', 'Testimony', 'Video', 'Benediction']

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
  const [picking, setPicking] = useState(false)
  const [teamId, setTeamId] = useState('')
  const [kind, setKind] = useState<'item' | 'header'>('item')

  if (!plan)
    return (
      <Empty>
        {t('Plan not found.')} <a href="#/services">{t('Back to services')}</a>
      </Empty>
    )

  // Each section gets its own colour, shared by the items under it, so the order reads at a glance.
  let section = -1
  const tones = plan.items.map((item) => {
    if (item.type === 'header') section++
    return section < 0 ? '' : `tone-${section % 5}`
  })

  const mut = (fn: (p: Plan) => void) =>
    update((d) => {
      const p = d.plans.find((x) => x.id === id)
      if (p) fn(p)
    })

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

  const total = plan.items.reduce((sum, i) => sum + (i.minutes || 0), 0)
  const team = db.teams.find((t) => t.id === teamId)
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
      {edit && (
        <p className="notice info no-print" style={{ marginBottom: '1rem' }}>
          {t('Editing. Changes save automatically.')}
        </p>
      )}

      <div className="two-col">
        <div className="card">
          <div className="spread">
            <h2 style={{ margin: 0 }}>{t('Order of service')}</h2>
            <span className="muted small">{t('{n} min total', { n: total })}</span>
          </div>

          {plan.items.length === 0 ? (
            <Empty>{t('Nothing added yet.')}</Empty>
          ) : (
            <ul className="items" style={{ marginTop: '.75rem' }}>
              {plan.items.map((item, i) => {
                const song = item.type === 'song' ? db.songs.find((s) => s.id === item.songId) : undefined
                const cover = spotifyCover(song?.cover)
                return (
                <li key={item.id} className={`${item.type === 'header' ? 'header' : item.type === 'song' ? 'song-row' : 'plain-row'} ${tones[i]}`}>
                  {item.type === 'song' &&
                    (cover ? (
                      <img className="song-art" src={cover} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="song-art" aria-hidden="true">♪</span>
                    ))}
                  {item.type === 'item' && <span className="item-dot" aria-hidden="true" />}
                  <div className="grow">
                    <div className="item-title">{item.title}</div>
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
                        {[song?.artist, song?.lead && t('Lead {name}', { name: song.lead }), item.notes].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  {song && <span className="no-print"><SongLink url={song.link} /></span>}
                  {item.type !== 'header' && (
                    <input
                      className="mins no-print"
                      type="number"
                      min={0}
                      aria-label={t('Minutes for {title}', { title: item.title })}
                      value={item.minutes}
                      onChange={(e) => mut((p) => (p.items[i].minutes = Math.max(0, Number(e.target.value) || 0)))}
                    />
                  )}
                  {item.type !== 'header' && <span className="muted small">{t('min')}</span>}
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

          <div className="stack no-print admin-only" style={{ marginTop: '1rem', gap: '.6rem' }}>
            <div className="picks">
              <span className="muted small">{t('Add a section:')}</span>
              {SECTIONS.map((name) => (
                <button
                  key={name}
                  className="pick"
                  // The title is free text from here on, so it is saved in the language the admin picked it in.
                  onClick={() => mut((p) => p.items.push({ id: uid(), type: 'header', title: t(name), minutes: 0, notes: '' }))}
                >
                  {t(name)}
                </button>
              ))}
            </div>
            <div className="row">
              <button className="primary" onClick={() => setPicking(true)}>
                + {t('Add song')}
              </button>
              <span className="muted small">{t('From your library, a typed title or a link')}</span>
            </div>
            {picking && <SongPicker planId={id} onClose={() => setPicking(false)} />}
            <form
              className="row"
              onSubmit={(e) => {
                const f = formData(e)
                const form = e.currentTarget
                mut((p) =>
                  p.items.push({
                    id: uid(),
                    type: f.kind === 'header' ? 'header' : 'item',
                    title: f.title,
                    minutes: f.kind === 'header' ? 0 : Number(f.minutes) || 0,
                    notes: f.notes,
                  }),
                )
                form.reset()
              }}
            >
              <select name="kind" aria-label={t('Kind')} value={kind} onChange={(e) => setKind(e.target.value as 'item' | 'header')}>
                <option value="item">{t('Item')}</option>
                <option value="header">{t('Section header')}</option>
              </select>
              <input
                className="grow"
                name="title"
                list={kind === 'header' ? 'section-names' : 'item-names'}
                placeholder={kind === 'header' ? t('Pick a section or type your own') : t('e.g. Sermon, Prayer, Offering')}
                required
              />
              <datalist id="section-names">
                {SECTIONS.map((n) => (
                  <option key={n} value={t(n)} />
                ))}
              </datalist>
              <datalist id="item-names">
                {ITEMS.map((n) => (
                  <option key={n} value={t(n)} />
                ))}
              </datalist>
              <input name="notes" placeholder={t('Notes')} style={{ width: '8rem' }} />
              <input name="minutes" type="number" min={0} defaultValue={5} style={{ width: '4.5rem' }} aria-label={t('Minutes')} />
              <button>{t('Add')}</button>
            </form>
          </div>
        </div>

        <div className="card">
          <h2>{t('Team schedule')}</h2>
          {plan.assignments.length === 0 ? (
            <Empty>{t('No one scheduled yet.')}</Empty>
          ) : (
            <ul className="items">
              {plan.assignments.map((a, i) => (
                <li key={a.id} className="wrap">
                  <Avatar name={fullName(db.people.find((p) => p.id === a.personId))} />
                  <div className="grow">
                    <strong>{fullName(db.people.find((p) => p.id === a.personId))}</strong>
                    <div className="muted small">
                      {db.teams.find((t) => t.id === a.teamId)?.name ?? t('Team')} · {a.position}
                    </div>
                  </div>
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
                  <button className="ghost sm danger no-print admin-only" aria-label={t('Remove')}onClick={() => mut((p) => p.assignments.splice(i, 1))}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          {db.teams.length === 0 || people.length === 0 ? (
            <p className="muted small no-print admin-only">{t('Add people and teams first, then schedule them here.')}</p>
          ) : (
            <form
              className="stack no-print admin-only"
              style={{ gap: '.5rem', marginTop: '1rem' }}
              onSubmit={(e) => {
                const f = formData(e)
                const chosen = db.people.find((x) => x.id === f.personId)
                if (chosen?.unavailable?.includes(plan.date) && !confirm(t('{name} said they cannot serve on this day. Schedule them anyway?', { name: fullName(chosen) }))) return
                mut((p) =>
                  p.assignments.push({ id: uid(), personId: f.personId, teamId: f.teamId, position: f.position, status: 'pending' }),
                )
                // Once the change has reached the server, have the "asked to serve" email go out now
                // rather than at the next hourly run.
                setTimeout(() => void supabase.functions.invoke('send-reminders', { body: {} }), 5000)
                const who = db.people.find((x) => x.id === f.personId)
                toast(
                  who?.email
                    ? t('{name} will get an email asking them to accept or decline.', { name: fullName(who) })
                    : t('{name} has no email in People, so no request email can be sent.', { name: fullName(who) }),
                )
              }}
            >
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
                  {db.teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </select>
                {team && team.positions.length > 0 ? (
                  <select className="grow" name="position" aria-label={t('Position')} key={team.id}>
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
            <Field label={t('Call time for the team (optional)')}>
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
                  if (confirm(t('Delete this plan and its schedule?'))) {
                    remove('plans', plan.id)
                    location.hash = '#/services'
                  }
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
