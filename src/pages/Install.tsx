import { useEffect, useState } from 'react'
import type React from 'react'
import { t } from '../i18n'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
}

// The browser fires this once, early, so it is captured at load rather than when Settings opens.
let saved: InstallPrompt | null = null
const waiting = new Set<() => void>()
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  saved = e as InstallPrompt
  waiting.forEach((f) => f())
})

/** Explains how to put the app on a phone or computer, with a one-tap button where the browser allows it. */
export default function Install() {
  const [, bump] = useState(0)
  useEffect(() => {
    const f = () => bump((n) => n + 1)
    waiting.add(f)
    return () => void waiting.delete(f)
  }, [])

  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  if (installed) return null

  const ua = navigator.userAgent
  const device = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(ua) ? 'android' : 'computer'
  const steps: [string, React.ReactNode][] = [
    ['ios', <><strong>{t('iPhone or iPad:')}</strong> {t('open this page in Safari, tap the Share button, then')} <em>{t('Add to Home Screen')}</em>.</>],
    ['android', <><strong>{t('Android:')}</strong> {t('in Chrome, open the menu (three dots) and tap')} <em>{t('Install app')}</em> {t('or')}{' '}<em>{t('Add to Home screen')}</em>.</>],
    ['computer', <><strong>{t('Computer:')}</strong> {t('in Chrome or Edge, click the install icon at the right end of the address bar.')}</>],
  ]

  return (
    <div className="card install-card">
      <h2>{t('Install the app')}</h2>
      <p className="muted small">{t('Add it to your home screen so it opens like any other app.')}</p>
      {saved && (
        <button
          className="primary"
          style={{ margin: '.7rem 0 .3rem' }}
          onClick={() => {
            void saved?.prompt()
            saved = null
            bump((n) => n + 1)
          }}
        >
          {t('Install now')}
        </button>
      )}
      <ul className="small install-steps">
        {steps.filter(([kind]) => kind === device).map(([kind, body]) => <li key={kind} className="here"><span className="here-tag">{t('This device')}</span>{body}</li>)}
      </ul>
      <details className="other-devices">
        <summary>{t('Other devices')}</summary>
        <ul className="small install-steps">
          {steps.filter(([kind]) => kind !== device).map(([kind, body]) => <li key={kind}>{body}</li>)}
        </ul>
      </details>
    </div>
  )
}
