import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
