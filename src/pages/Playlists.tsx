import { useEffect, useState } from 'react'
import { usePlaylistImport } from '../usePlaylistImport'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { Icon } from '../icons'
import { spotifyCover, spotifyPlaylistId, youtubePlaylistId } from '../logic/song'
import { remove, save, uid, useDB } from '../store'
import type { Playlist } from '../types'
import { Field, Header, Modal } from '../ui'

const link = (id: string) => `https://open.spotify.com/playlist/${id}`
const ytLink = (id: string) => `https://www.youtube.com/playlist?list=${id}`

/** Where a saved playlist plays: Spotify or YouTube, or null when its link is not usable. */
function source(item: Playlist) {
  if (/^[A-Za-z0-9]{22}$/.test(item.spotifyId))
    return { name: 'Spotify', href: link(item.spotifyId), embed: `https://open.spotify.com/embed/playlist/${item.spotifyId}`, height: 352 }
  if (item.youtubeId && youtubePlaylistId(ytLink(item.youtubeId)))
    return { name: 'YouTube', href: ytLink(item.youtubeId), embed: `https://www.youtube.com/embed/videoseries?list=${item.youtubeId}&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}`, height: 230 }
  return null
}

function Cover({ url }: { url?: string }) {
  const [failed, setFailed] = useState('')
  const src = spotifyCover(url)
  return src && src !== failed
    ? <img className="playlist-cover" src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
    : <Icon name="songs" size={26} />
}

export default function Playlists() {
  const { playlists, songs } = useDB()
  const admin = useIsAdmin()
  const importer = usePlaylistImport()
  const [active, setActive] = useState('')
  const [editing, setEditing] = useState<Playlist | null>(null)
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')
  const [custom, setCustom] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ id: string; title: string; cover?: string } | null>(null)
  const spotify = spotifyPlaylistId(url)
  const youtube = spotify ? null : youtubePlaylistId(url)
  const id = spotify ?? (youtube ? `yt:${youtube}` : null)
  const details = preview?.id === id ? preview : null
  const loading = !!id && !details
  const cover = details?.cover || (editing && id === (editing.spotifyId || (editing.youtubeId ? `yt:${editing.youtubeId}` : '')) ? editing.cover : undefined)

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    let active = true
    const timer = window.setTimeout(() => controller.abort(), 6500)
    async function lookup(spotifyId: string) {
      try {
        const lookupUrl = spotifyId.startsWith('yt:')
          ? 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(ytLink(spotifyId.slice(3)))
          : 'https://open.spotify.com/oembed?url=' + encodeURIComponent(link(spotifyId))
        const response = await fetch(lookupUrl, {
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
    setUrl(item?.spotifyId ? link(item.spotifyId) : item?.youtubeId ? ytLink(item.youtubeId) : '')
    setCustom(item?.title || null)
    setPreview(null)
    setEditing(item)
  }

  return (
    <>
      <Header title={t('Playlists')} sub={t('Spotify and YouTube playlists the choir can listen to here.')}>
        {admin && playlists.some(p => p.spotifyId) && <button disabled={importer.busy} onClick={() => void importer.refreshAll()}>{t('Refresh from Spotify')}</button>}
        {admin && <button className="primary" disabled={importer.busy} onClick={() => edit({ id: '', title: '', spotifyId: '' })}>{t('Add playlist')}</button>}
      </Header>
      {admin && importer.connected && (
        <p className="spotify-state">
          <span className="fact ok">{t('Spotify connected')}</span>
          <button className="ghost sm on-photo" disabled={importer.busy} onClick={importer.disconnect}>{t('Disconnect Spotify')}</button>
        </p>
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
      {!playlists.length && (
        <div className="card playlist-empty">
          <Icon name="songs" size={34} />
          <h2>{t('No playlists yet.')}</h2>
          <p className="muted">{admin
            ? t('Add a Spotify or YouTube playlist so the choir can listen to the songs before a service.')
            : t('Your leader has not added a playlist yet.')}</p>
          {admin && <button className="primary" onClick={() => edit({ id: '', title: '', spotifyId: '' })}>{t('Add playlist')}</button>}
        </div>
      )}
      <div className="playlist-grid">
        {playlists.map(item => {
          const open = active === item.id
          const from = source(item)
          const valid = !!from
          const onSpotify = from?.name === 'Spotify'
          return (
            <section key={item.id} className={`card playlist ${from?.name === 'YouTube' ? 'yt' : 'sp'}${open ? ' open' : ''}`}>
              <div className="playlist-heading">
                <span className="playlist-art"><Cover url={item.cover} /></span>
                <div className="playlist-text">
                  <span className="eyebrow">{from?.name === 'YouTube' ? t('YouTube playlist') : t('Spotify playlist')}</span>
                  <h2>{item.title}</h2>
                  {valid ? (
                    <div className="playlist-actions">
                      <button className="primary" aria-expanded={open} onClick={() => setActive(open ? '' : item.id)}>
                        {open ? t('Hide player') : <>▶ {t('Play here')}</>}
                      </button>
                      <a className="btn" href={from.href} target="_blank" rel="noopener noreferrer">
                        {onSpotify ? t('Open in Spotify') : t('Open in {name}', { name: 'YouTube' })} <span aria-hidden="true">↗</span>
                      </a>
                    </div>
                  ) : <p className="notice">{t('Paste a full Spotify or YouTube playlist link.')}</p>}
                </div>
              </div>
              {from && open && (
                <>
                  <iframe title={from.name + ' · ' + item.title} src={from.embed}
                    width="100%" height={from.height} allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                    allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
                  {onSpotify && <p className="muted small">{t('Playback depends on Spotify. Open Spotify if the player only offers previews.')}</p>}
                </>
              )}
              {admin && (
                <div className="playlist-admin">
                  {onSpotify && <button className="ghost sm" disabled={importer.busy} title={t('Adds any new songs from this playlist to the library.')} onClick={() => void importer.run(item.spotifyId)}>{importer.busy ? t('Importing…') : t('Import songs')}</button>}
                  <button className="ghost sm" disabled={importer.busy} onClick={() => edit(item)} aria-label={t('Edit playlist') + ' · ' + item.title}>{t('Edit playlist')}</button>
                </div>
              )}
            </section>
          )
        })}
      </div>
      {playlists.length > 0 && (
        <a className="library-link" href="#/songs">
          <Icon name="songs" size={20} />
          <span>{t('{n} songs in the library', { n: songs.length })}</span>
          <span aria-hidden="true">→</span>
        </a>
      )}
      {admin && editing && (!editing.id || playlists.some(p => p.id === editing.id)) && (
        <Modal title={editing.id ? t('Edit playlist') : t('Add playlist')} onClose={() => edit(null)}>
          <form className="form playlist-form" onSubmit={e => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const title = String(data.get('title') ?? '').trim()
            const entered = String(data.get('url') ?? '')
            const spotifyId = spotifyPlaylistId(entered) ?? ''
            const youtubeId = spotifyId ? '' : youtubePlaylistId(entered) ?? ''
            if (loading) return
            if (!spotifyId && !youtubeId) return setError(t('Paste a full Spotify or YouTube playlist link.'))
            if (!title) return setError(t('Enter a playlist title.'))
            if (playlists.some(p => p.id !== editing.id && (spotifyId ? p.spotifyId === spotifyId : p.youtubeId === youtubeId)))
              return setError(t('This playlist is already in Songs.'))
            save('playlists', { id: editing.id || uid(), title, spotifyId, ...(youtubeId ? { youtubeId } : {}), ...(cover ? { cover } : {}) })
            edit(null)
            if (spotifyId && data.has('import')) void importer.run(spotifyId)
          }}>
            <Field label={t('Spotify or YouTube playlist link')}>
              <input name="url" inputMode="url" required autoFocus placeholder="https://…"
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
            <p className="muted small">{t('Use Share → Copy link in Spotify or YouTube. Choose a playlist your choir can open.')}</p>
            <div className="playlist-preview">
              <Cover url={cover} />
              <Field label={t('Title')}>
                <input name="title" required maxLength={100} value={custom ?? details?.title ?? ''}
                  onChange={e => { setCustom(e.target.value); setError('') }} />
              </Field>
            </div>
            <div role="status" className="muted small">
              {loading ? t('Getting playlist details…') :
                details && !details.title ? t('The playlist details could not be loaded. Enter a title to save it anyway.') :
                details && !cover ? t('No cover available.') : null}
            </div>
            {!youtube && (
              <label className="row">
                <input type="checkbox" name="import" defaultChecked={!editing.id} />
                {t('Import tracks into Songs for all choir members')}
              </label>
            )}
            {error && <p role="alert" className="notice bad">{error}</p>}
            <div className="row">
              <button className="primary" disabled={loading}>{t('Save')}</button>
              <button type="button" onClick={() => edit(null)}>{t('Cancel')}</button>
              {editing.id && <button type="button" className="danger" onClick={() => {
                if (!confirm(t('Remove “{name}” from Church Planner? The original playlist is not deleted.', { name: editing.title }))) return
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
