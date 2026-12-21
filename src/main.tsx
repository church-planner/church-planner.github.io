import { unsavedCount } from './store'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { loadLanguage } from './i18n'
import { watchForUpdates } from './update'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/bricolage-grotesque'
import './styles.css'

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {}) // optional: only needed for the install prompt
if (import.meta.env.PROD) watchForUpdates()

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
    <App />
  </StrictMode>,
)

// Unsent changes (cotisations above all, which are never written to this device) would be lost by
// closing or reloading now, so the browser asks first.
addEventListener('beforeunload', (e) => {
  if (unsavedCount() > 0) e.preventDefault()
})
