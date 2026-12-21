import { useState } from 'react'
import { supabase } from '../cloud'
import { update, useDB } from '../store'
import { Field } from '../ui'

const ZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf(key: string): string[] }).supportedValuesOf('timeZone')
  } catch {
    return [Intl.DateTimeFormat().resolvedOptions().timeZone]
  }
})()

/** Admin controls for the automatic "you are serving tomorrow" reminders. */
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
    setResult({ ok: true, text: `Sample email sent to ${(data as { to: string }).to}. Serving emails are working.` })
  }

  return (
    <div className="card">
      <h2>Serving emails</h2>
      <p className="muted small">
        When you schedule someone on a service plan they get an email asking them to accept or decline, and a reminder
        24 hours before the service unless they declined. Both go to the email on their entry in People, so make sure
        each person has one.
      </p>
      <label className="row" style={{ margin: '.8rem 0', gap: '.6rem' }}>
        <input type="checkbox" checked={db.reminders} onChange={(e) => update((d) => (d.reminders = e.target.checked))} />
        <span>Send serving emails automatically</span>
      </label>
      <Field label="Church time zone (used to work out when 24 hours before is)">
        <select value={db.timezone} onChange={(e) => update((d) => (d.timezone = e.target.value))}>
          {!ZONES.includes(db.timezone) && <option value={db.timezone}>{db.timezone || 'Choose…'}</option>}
          {ZONES.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
      </Field>
      <div className="row" style={{ marginTop: '.9rem' }}>
        <button disabled={busy} onClick={() => void test()}>
          {busy ? 'Sending…' : 'Send me a sample email'}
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
