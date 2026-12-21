import { unsavedCount } from './store'

// Browsers keep the app's start page for a while, so a newly published version can take
// minutes to show up. This asks the server directly which version is current and, when it
// differs from the one running, loads it.
const bundle = (html: string) => html.match(/assets\/index-[\w-]+\.js/)?.[0]
const running = bundle(document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? '')
let checking = false

async function check() {
  if (checking || !running || document.visibilityState !== 'visible') return
  checking = true
  try {
    const res = await fetch(`./index.html?t=${Date.now()}`, { cache: 'no-store' })
    const latest = res.ok ? bundle(await res.text()) : undefined
    const tried = new URLSearchParams(location.search).get('v')
    // Never interrupt unsaved work, and never retry the same version twice (no reload loops).
    if (latest && latest !== running && latest !== tried && unsavedCount() === 0)
      location.replace(`${location.pathname}?v=${encodeURIComponent(latest)}${location.hash}`)
  } catch {
    // offline: try again next time
  } finally {
    checking = false
  }
}

export function watchForUpdates() {
  void check()
  document.addEventListener('visibilitychange', () => void check())
  setInterval(() => void check(), 5 * 60 * 1000)
}
