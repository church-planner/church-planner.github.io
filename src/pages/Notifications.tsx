import { useEffect, useState } from 'react'
import { t } from '../i18n'
import { disablePush, enablePush, pushState, testPush, type PushState } from '../push'
import { toast } from '../ui'

const HIDE_KEY = 'cp-push-later'

function usePush() {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void pushState().then(setState, () => setState('unsupported')) }, [])
  const turnOn = async () => {
    setBusy(true)
    const next = await enablePush().catch(() => 'off' as PushState)
    setBusy(false)
    setState(next)
    toast(next === 'on' ? t('Notifications are on for this device.') : next === 'blocked' ? t('Notifications are blocked. Allow them for this app in your phone or browser settings.') : t('Notifications could not be turned on. Try again.'))
  }
  return { state, setState, busy, turnOn }
}

/** Settings card: turn notifications on or off for this device and send a test. */
export function NotificationSettings() {
  const { state, setState, busy, turnOn } = usePush()
  if (!state) return null
  return (
    <div className="card">
      <h2>{t('Notifications')}</h2>
      <p className="muted small">{t('Get a notification on this device when you are asked to serve, so you can accept or decline right away.')}</p>
      {state === 'needs-install' && <p className="notice">{t('On iPhone, first add the app to your Home Screen (Share, then Add to Home Screen) and open it from there.')}</p>}
      {state === 'unsupported' && <p className="notice">{t('This browser cannot show notifications. Install the app or use Chrome, Edge or Safari.')}</p>}
      {state === 'blocked' && <p className="notice bad">{t('Notifications are blocked. Allow them for this app in your phone or browser settings.')}</p>}
      {state === 'off' && <button className="primary" disabled={busy} onClick={() => void turnOn()} style={{ marginTop: '.8rem' }}>{t('Turn on notifications')}</button>}
      {state === 'on' && (
        <div className="row" style={{ marginTop: '.8rem', gap: '.5rem', flexWrap: 'wrap' }}>
          <span className="badge confirmed">{t('On for this device')}</span>
          <button onClick={() => void testPush().then((ok) => toast(ok ? t('Test notification sent.') : t('The test notification could not be sent.')))}>{t('Send a test')}</button>
          <button className="ghost" onClick={() => void disablePush().then(() => setState('off'))}>{t('Turn off')}</button>
        </div>
      )}
    </div>
  )
}

/** A one-line prompt on Home for people who have not decided yet. */
export function NotificationPrompt() {
  const { state, busy, turnOn } = usePush()
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1')
  if (state !== 'off' || hidden) return null
  return (
    <div className="card notify-prompt">
      <span>{t('Get notified on this device when you are asked to serve.')}</span>
      <button className="primary sm" disabled={busy} onClick={() => void turnOn()}>{t('Turn on')}</button>
      <button className="ghost sm" onClick={() => { localStorage.setItem(HIDE_KEY, '1'); setHidden(true) }}>{t('Not now')}</button>
    </div>
  )
}
