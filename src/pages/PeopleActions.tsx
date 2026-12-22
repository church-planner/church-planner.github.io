import { useState } from 'react'
import { APP_URL, supabase } from '../cloud'
import { t } from '../i18n'
import { flushNow, uid, update, useDB } from '../store'
import type { Person } from '../types'
import { Field, Modal, fmtDate, fmtTime, fullName, today } from '../ui'

/** Emails someone an invitation to open the app and choose a password. */
export function InviteToJoin({ email = '', onClose }: { email?: string; onClose: () => void }) {
  const [value, setValue] = useState(email)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const send = async () => {
    const to = value.trim().toLowerCase()
    setBusy(true)
    setError('')
    const { data, error } = await supabase.functions.invoke('invite-member', { body: { email: to, redirectTo: APP_URL } })
    setBusy(false)
    if (error) {
      const detail = await (error as { context?: Response }).context?.json().catch(() => null)
      return setError(detail?.error ?? error.message)
    }
    const { status, emailed } = data as { status: string; emailed?: boolean }
    setDone(
      status === 'already'
        ? t('{email} already has access.', { email: to })
        : emailed === false
          ? t('{email} now has access, but the email could not be sent. Ask them to use "Forgot password?" on the sign-in page.', { email: to })
          : status === 'approved'
            ? t('{email} already has a login, so no invitation was needed. They now have access and we emailed them the sign-in link.', { email: to })
            : t('Invitation emailed to {email}. The link lets them choose a password and opens the app.', { email: to }),
    )
  }
  return (
    <Modal title={t('Invite to join')} onClose={onClose}>
      {done ? (
        <div className="stack">
          <p className="notice good">{done}</p>
          <div className="row">
            <button onClick={() => (setDone(''), setValue(''))}>{t('Invite someone else')}</button>
            <button className="primary" onClick={onClose}>{t('Done')}</button>
          </div>
        </div>
      ) : (
        <form className="stack" onSubmit={(e) => (e.preventDefault(), void send())}>
          <p className="muted">{t('They get an email with a button to choose a password. They can then see the schedule, songs and chat, but cannot change anything.')}</p>
          <Field label={t('Email')}>
            <input type="email" value={value} onChange={(e) => setValue(e.target.value)} maxLength={254} required autoFocus />
          </Field>
          {error && <p className="notice bad" role="alert">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy}>{busy ? t('Sending…') : t('Send invitation')}</button>
            <a className="btn ghost" href="#/settings">{t('Who has access')}</a>
          </div>
        </form>
      )}
    </Modal>
  )
}

/** Puts one person on a coming service and emails them the request to accept or decline. */
export function AskToServe({ person, onClose }: { person: Person; onClose: () => void }) {
  const db = useDB()
  const plans = db.plans.filter((p) => p.date >= today()).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const [planId, setPlanId] = useState(plans[0]?.id ?? '')
  const [teamId, setTeamId] = useState(db.teams[0]?.id ?? '')
  const team = db.teams.find((x) => x.id === teamId)
  const [position, setPosition] = useState(team?.positions[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const plan = plans.find((p) => p.id === planId)
  const name = fullName(person)
  const already = plan?.assignments.find((a) => a.personId === person.id && a.status !== 'declined')

  const send = async () => {
    if (!plan || !team || !position.trim()) return
    update((d) => {
      d.plans.find((p) => p.id === plan.id)?.assignments.push({ id: uid(), personId: person.id, teamId: team.id, position: position.trim(), status: 'pending' })
    })
    setBusy(true)
    const saved = (await flushNow()) === 'saved'
    let mailed = false
    let held = false
    if (saved) {
      const { data, error } = await supabase.functions.invoke('send-reminders', { body: {} })
      // While requests are on hold, neither the email nor the phone notification goes out.
      if (!data?.hold) void supabase.functions.invoke('push', { body: { action: 'invite', planId: plan.id } })
      held = !!data?.hold
      mailed = !!person.email && !error && data?.status === 'ok' && !data.failed && !data.hold
    }
    setBusy(false)
    setDone(
      !saved
        ? t('{name} is scheduled, but it is not saved yet. The request email goes out once you are back online.', { name })
        : held
          ? t('{name} is scheduled. Requests to serve are on hold, so nothing was sent.', { name })
        : !person.email
          ? t('{name} has no email in People, so no request email can be sent.', { name })
          : mailed
            ? t('Request emailed to {name}. They can accept or decline from the email.', { name })
            : t('{name} is scheduled, but the email could not be sent now. It will be tried again within the hour.', { name }),
    )
  }

  return (
    <Modal title={t('Ask {name} to serve', { name: person.firstName })} onClose={() => !busy && onClose()}>
      {done ? (
        <div className="stack">
          <p className="notice good">{done}</p>
          <div className="row">
            {plan && <a className="btn" href={`#/services/${plan.id}`}>{t('Open the service')}</a>}
            <button className="primary" onClick={onClose}>{t('Done')}</button>
          </div>
        </div>
      ) : plans.length === 0 || db.teams.length === 0 ? (
        <p className="muted">{t('Create a service and its teams under Services first.')}</p>
      ) : (
        <form className="stack" onSubmit={(e) => (e.preventDefault(), void send())}>
          <Field label={t('Service')}>
            <select value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {plans.slice(0, 30).map((p) => (
                <option key={p.id} value={p.id}>
                  {fmtDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {p.title}{p.time ? ` · ${fmtTime(p.time)}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <div className="row">
            <Field label={t('Team')}>
              <select value={teamId} onChange={(e) => { setTeamId(e.target.value); setPosition(db.teams.find((x) => x.id === e.target.value)?.positions[0] ?? '') }}>
                {db.teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </Field>
            <Field label={t('Role')}>
              {team && team.positions.length > 0 ? (
                <select value={position} onChange={(e) => setPosition(e.target.value)}>
                  {team.positions.map((x) => <option key={x}>{x}</option>)}
                </select>
              ) : (
                <input value={position} onChange={(e) => setPosition(e.target.value)} maxLength={40} required />
              )}
            </Field>
          </div>
          {already && <p className="notice">{t('{name} is already on this service as {role}.', { name: person.firstName, role: already.position })}</p>}
          {plan && person.unavailable?.includes(plan.date) && <p className="notice bad">{t('{name} said they cannot serve on this day.', { name: person.firstName })}</p>}
          {!person.email && <p className="notice">{t('{name} has no email in People, so no request email can be sent.', { name })}</p>}
          <button className="primary" disabled={busy}>{busy ? t('Sending…') : person.email ? t('Schedule and send the request') : t('Schedule')}</button>
        </form>
      )}
    </Modal>
  )
}
