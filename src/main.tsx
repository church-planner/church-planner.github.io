import { unsavedCount } from './store'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { loadLanguage } from './i18n'
import { watchForUpdates } from './update'
import { Safety } from './Safety'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/fraunces/opsz.css'
import '@fontsource-variable/fraunces/opsz-italic.css'
import './styles.css'
import './look.css'

// A tapped notification asks the open app to show a page. Only this app's own pages are accepted.
if ('serviceWorker' in navigator)
  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data as { type?: string; url?: string } | null
    if (d?.type !== 'open' || typeof d.url !== 'string') return
    try {
      const u = new URL(d.url, location.href)
      if (u.origin === location.origin && u.pathname === location.pathname) location.hash = u.hash
    } catch {
      /* ignore */
    }
  })
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {}) // optional: only needed for the install prompt
if (import.meta.env.PROD) watchForUpdates()

// Fault-finding for screen glitches: ?calm= with any of b (no live blur on the photos), g (no frosted
// glass), s (no motion at all), p (no photos) switches that part off for this visit only.
for (const c of new URLSearchParams(location.search).get('calm') ?? '') if ('bgsp'.includes(c)) document.documentElement.classList.add(`calm-${c}`)

// Never run inside another website's frame (stops a look-alike page from tricking people into clicks).
if (window.top !== window.self) {
  document.body.replaceChildren()
  throw new Error('Church Planner cannot be embedded in another page.')
}

// The language is ready before any screen is loaded, so every text is right from the first frame.
await loadLanguage()
const { default: App } = await import('./App')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safety>
      <App />
    </Safety>
  </StrictMode>,
)

// Unsent changes (cotisations above all, which are never written to this device) would be lost by
// closing or reloading now, so the browser asks first.
addEventListener('beforeunload', (e) => {
  if (unsavedCount() > 0) e.preventDefault()
})
