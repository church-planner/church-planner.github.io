import MailControls from './MailControls'
import { useState } from 'react'
import { supabase } from '../cloud'
import { t } from '../i18n'
import { Icon, type IconName } from '../icons'
import { isRehearsal } from '../logic/calendar'
import { update, useDB } from '../store'
import { Field, fmtDate, fmtTime, today } from '../ui'

const ZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf(key: string): string[] }).supportedValuesOf('timeZone')
  } catch {
    return [Intl.DateTimeFormat().resolvedOptions().timeZone]
  }
})()

/** Admin controls for the automatic emails: serving requests, service reminders and practice reminders. */
export default function Reminders() {
  const db = useDB()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const test = async () => {
    setBusy(true)
    setResult(null)
    const { data, error } = await supabase.functions.invoke('send-reminders', { body: { test: true } })
    setBusy(false)
    if (error) {
      const detail = await (error as { context?: Response }).context?.json().catch(() => null)
      return setResult({ ok: false, text: detail?.error ?? error.message })
    }
    setResult({ ok: true, text: t('Sample email sent to {email}. Serving emails are working.', { email: (data as { to: string }).to }) })
  }

  const serving = db.reminders
  const practice = db.practiceReminders !== false
  const active = db.people.filter((p) => p.status !== 'inactive')
  const reachable = active.filter((p) => p.email.trim()).length
  const now = today()
  const nextPractice = db.events.filter((e) => e.date >= now && isRehearsal(e.title)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0]
  const nextService = db.plans.filter((p) => p.date >= now && p.assignments.some((a) => a.status !== 'declined')).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]
  const when = (date: string, time: string) => fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' }) + (time ? ` · ${fmtTime(time)}` : '')

  const line = (icon: IconName, title: string, text: string, on: boolean, next?: string) => (
    <li className={on ? undefined : 'off'}>
      <span className="notice-icon"><Icon name={icon} /></span>
      <div className="grow">
        <strong>{title}</strong>
        <small>{text}</small>
        {on && next && <small className="next">{next}</small>}
      </div>
      <span className={`fact ${on ? 'ok' : ''}`}>{on ? t('On') : t('Off')}</span>
    </li>
  )

  return (
    <div className="card reminders">
      <span className="eyebrow">{t('Automatic emails')}</span>
      <h2>{t('Reminders')}</h2>
      <p className="muted small">
        {t('{n} of {m} people have an email and can receive these.', { n: reachable, m: active.length })}
      </p>

      <MailControls />
      <ul className="about-list remind-list">
        {line('inbox', t('Request to serve'), t('Requests wait for the scheduled release, then follow new assignments.'), serving)}
        {line('calendar', t('The week ahead'), t('One weekly email with your services and arrival times.'), serving,
          nextService && t('Next: {what}', { what: `${nextService.title} · ${when(nextService.date, nextService.time)}` }))}
        {line('songs', t('Practice reminder'), t('Rehearsals are included in the weekly email.'), practice,
          nextPractice ? t('Next: {what}', { what: `${nextPractice.title} · ${when(nextPractice.date, nextPractice.start)}` }) : t('No rehearsal on the calendar yet.'))}
      </ul>

      <div className="announce-options">
        <label>
          <input type="checkbox" checked={serving} onChange={(e) => update((d) => (d.reminders = e.target.checked))} />
          <span><strong>{t('Send serving emails automatically')}</strong><small>{t('Requests to serve and service reminders.')}</small></span>
        </label>
        <label>
          <input type="checkbox" checked={practice} onChange={(e) => update((d) => (d.practiceReminders = e.target.checked))} />
          <span><strong>{t('Send practice reminders automatically')}</strong><small>{t('Any calendar event with "rehearsal" or "practice" in its name.')}</small></span>
        </label>
      </div>

      <div className="remind-foot">
        <Field label={t('Church time zone')}>
          <select value={db.timezone} onChange={(e) => update((d) => (d.timezone = e.target.value))}>
            {!ZONES.includes(db.timezone) && <option value={db.timezone}>{db.timezone || t('Choose…')}</option>}
            {ZONES.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </Field>
        <button disabled={busy} onClick={() => void test()}>
          {busy ? t('Sending…') : t('Send me a sample email')}
        </button>
      </div>
      {result && (
        <p className={`notice ${result.ok ? 'good' : 'bad'}`} style={{ marginTop: '.7rem' }}>
          {result.text}
        </p>
      )}
    </div>
  )
}
