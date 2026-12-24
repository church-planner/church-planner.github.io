import { Component, type ReactNode } from 'react'
import { t } from './i18n'

const KEY = 'cp-recovered-at'
// A page file that is no longer on the server: a newer version was published while this one was open.
const stale = (e: unknown) => /dynamically imported module|module script failed|error loading dynamically|Failed to fetch|ChunkLoadError/i.test(String((e as Error)?.message ?? e))

/** Loads the current version, at most once a minute so a broken page cannot reload itself forever. */
function reloadOnce() {
  const last = Number(sessionStorage.getItem(KEY) ?? 0)
  if (Date.now() - last < 60_000) return false
  sessionStorage.setItem(KEY, String(Date.now()))
  location.reload()
  return true
}

/**
 * Without this, one error anywhere takes the whole app off the screen and leaves it blank.
 * An out-of-date copy reloads itself; anything else shows a way back.
 */
export class Safety extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(error)
    if (stale(error)) reloadOnce()
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="auth" style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh', padding: '1.5rem' }}>
        <div className="card" style={{ maxWidth: '26rem' }}>
          <h2>{t('Something went wrong')}</h2>
          <p className="muted">{t('Your saved work is safe. Reload to carry on.')}</p>
          <div className="row" style={{ marginTop: '1rem' }}>
            <button className="primary" onClick={() => location.reload()}>{t('Reload')}</button>
          </div>
        </div>
      </div>
    )
  }
}
