import { useEffect, useState } from 'react'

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

  return (
    <div className="card">
      <h2>Install the app</h2>
      <p className="muted small">Put Church Planner on your home screen so it opens like any other app. It is free and takes a few seconds.</p>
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
          Install now
        </button>
      )}
      <ul className="small" style={{ margin: '.6rem 0 0', paddingLeft: '1.1rem', display: 'grid', gap: '.3rem' }}>
        <li>
          <strong>iPhone or iPad:</strong> open this page in Safari, tap the Share button, then <em>Add to Home Screen</em>.
        </li>
        <li>
          <strong>Android:</strong> in Chrome, open the menu (three dots) and tap <em>Install app</em> or <em>Add to Home screen</em>.
        </li>
        <li>
          <strong>Computer:</strong> in Chrome or Edge, click the install icon at the right end of the address bar.
        </li>
      </ul>
    </div>
  )
}
