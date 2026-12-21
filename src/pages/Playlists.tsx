import { useEffect, useState } from 'react'
import { usePlaylistImport } from '../usePlaylistImport'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { Icon } from '../icons'
import { spotifyCover, spotifyPlaylistId } from '../logic/song'
import { remove, save, uid, useDB } from '../store'
import type { Playlist } from '../types'
import { Empty, Field, Header, Modal } from '../ui'

const link = (id: string) => `https://open.spotify.com/playlist/${id}`

function Cover({ url }: { url?: string }) {
  const [failed, setFailed] = useState('')
  const src = spotifyCover(url)
  return src && src !== failed
    ? <img className="playlist-cover" src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
    : <Icon name="songs" size={26} />
}

export default function Playlists() {
  const { playlists } = useDB()
  const admin = useIsAdmin()
  const importer = usePlaylistImport()
  const [active, setActive] = useState('')
  const [editing, setEditing] = useState<Playlist | null>(null)
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')
  const [custom, setCustom] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ id: string; title: string; cover?: string } | null>(null)
  const id = spotifyPlaylistId(url)
  const details = preview?.id === id ? preview : null
  const loading = !!id && !details
  const cover = details?.cover || (id === editing?.spotifyId ? editing?.cover : undefined)

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    let active = true
    const timer = window.setTimeout(() => controller.abort(), 6500)
    async function lookup(spotifyId: string) {
      try {
        const response = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent(link(spotifyId)), {
          signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
        })
        if (!response.ok) throw new Error('Spotify unavailable')
        const data = await response.json()
        const title = typeof data.title === 'string' ? data.title.trim().slice(0, 100) : ''
        if (active) setPreview({ id: spotifyId, title, cover: spotifyCover(data.thumbnail_url) })
      } catch {
        if (active) setPreview({ id: spotifyId, title: '' })
      } finally {
        window.clearTimeout(timer)
      }
    }
    void lookup(id)
    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [id])

  const edit = (item: Playlist | null) => {
    setError('')
    setUrl(item?.spotifyId ? link(item.spotifyId) : '')
    setCustom(item?.title || null)
    setPreview(null)
    setEditing(item)
  }

  return (
    <>
      <Header title={t('Playlists')}>
        {admin && <button className="primary" disabled={importer.busy} onClick={() => edit({ id: '', title: '', spotifyId: '' })}>{t('Add playlist')}</button>}
      </Header>
      {admin && playlists.length > 0 && (
        <div className="row">
          <button disabled={importer.busy} onClick={() => void importer.refreshAll()}>{t('Refresh from Spotify')}</button>
          {importer.connected && <button className="ghost" disabled={importer.busy} onClick={importer.disconnect}>{t('Disconnect Spotify')}</button>}
        </div>
      )}
      {admin && importer.message && <p className="notice" role="status">{importer.message}</p>}
      {admin && importer.setup && (
        <Modal title={t('Connect Spotify')} onClose={importer.dismiss}>
          <form className="stack" onSubmit={e => { e.preventDefault(); void importer.connect() }}>
            <p>{t('Sign in with your own Spotify account to add these tracks to the shared choir library.')}</p>
            {importer.message && <p role="alert">{importer.message}</p>}
            <div className="row">
              <button className="primary" disabled={importer.busy}>{t('Connect Spotify')}</button>
              <button type="button" onClick={importer.dismiss}>{t('Cancel')}</button>
            </div>
          </form>
        </Modal>
      )}
      <div className="stack playlist-list">
        {!playlists.length && <div className="card"><Empty>{t('No playlists yet.')}</Empty></div>}
        {playlists.map(item => {
          const open = active === item.id
          const valid = /^[A-Za-z0-9]{22}$/.test(item.spotifyId)
          return (
            <section key={item.id} className="card playlist">
              <div className="playlist-heading">
                <Cover url={item.cover} />
                <h2>{item.title}</h2>
                {admin && <button className="ghost" disabled={importer.busy} onClick={() => edit(item)} aria-label={t('Edit playlist') + ' · ' + item.title}>{t('Edit playlist')}</button>}
              </div>
              {valid ? (
                <>
                  <div className="playlist-actions">
                    <button className="primary" aria-expanded={open} onClick={() => setActive(open ? '' : item.id)}>
                      {open ? t('Hide player') : t('Show player')}
                    </button>
                    <a className="btn" href={link(item.spotifyId)} target="_blank" rel="noopener noreferrer">
                      {t('Open in Spotify')} <span aria-hidden="true">↗</span>
                    </a>
                    {admin && <button disabled={importer.busy} onClick={() => void importer.run(item.spotifyId)}>{t('Import songs')}</button>}
                  </div>
                  {open && (
                    <>
                      <iframe title={'Spotify · ' + item.title} src={`https://open.spotify.com/embed/playlist/${item.spotifyId}`}
                        width="100%" height="352" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                        allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
                      <p className="muted small">{t('Playback depends on Spotify. Open Spotify if the player only offers previews.')}</p>
                    </>
                  )}
                </>
              ) : <p className="notice">{t('Paste a full open.spotify.com playlist link.')}</p>}
            </section>
          )
        })}
      </div>
      {admin && editing && (!editing.id || playlists.some(p => p.id === editing.id)) && (
        <Modal title={editing.id ? t('Edit playlist') : t('Add playlist')} onClose={() => edit(null)}>
          <form className="form playlist-form" onSubmit={e => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const title = String(data.get('title') ?? '').trim()
            const spotifyId = spotifyPlaylistId(String(data.get('url') ?? ''))
            if (loading) return
            if (!spotifyId) return setError(t('Paste a full open.spotify.com playlist link.'))
            if (!title) return setError(t('Enter a playlist title.'))
            if (playlists.some(p => p.id !== editing.id && p.spotifyId === spotifyId))
              return setError(t('This playlist is already in Songs.'))
            save('playlists', { id: editing.id || uid(), title, spotifyId, ...(cover ? { cover } : {}) })
            edit(null)
            if (data.has('import')) void importer.run(spotifyId)
          }}>
            <Field label={t('Spotify playlist link')}>
              <input name="url" inputMode="url" required autoFocus placeholder="https://open.spotify.com/playlist/…"
                value={url} onChange={e => {
                  const value = e.target.value
                  if (spotifyPlaylistId(value) !== id) {
                    setPreview(null)
                    if (id) setCustom(null)
                  }
                  setUrl(value)
                  setError('')
                }} />
            </Field>
            <p className="muted small">{t('Use Share → Copy link in Spotify. Choose a playlist your choir can access.')}</p>
            <div className="playlist-preview">
              <Cover url={cover} />
              <Field label={t('Title')}>
                <input name="title" required maxLength={100} value={custom ?? details?.title ?? ''}
                  onChange={e => { setCustom(e.target.value); setError('') }} />
              </Field>
            </div>
            <div role="status" className="muted small">
              {loading ? t('Getting playlist details…') :
                details && !details.title ? t('Spotify could not load this playlist. Enter a title to save it manually.') :
                details && !cover ? t('No cover available.') : null}
            </div>
            <label className="row">
              <input type="checkbox" name="import" defaultChecked={!editing.id} />
              {t('Import tracks into Songs for all choir members')}
            </label>
            {error && <p role="alert" className="notice bad">{error}</p>}
            <div className="row">
              <button className="primary" disabled={loading}>{t('Save')}</button>
              <button type="button" onClick={() => edit(null)}>{t('Cancel')}</button>
              {editing.id && <button type="button" className="danger" onClick={() => {
                if (!confirm(t('Remove “{name}” from Church Planner? The original stays on Spotify.', { name: editing.title }))) return
                remove('playlists', editing.id)
                edit(null)
              }}>{t('Remove')}</button>}
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
