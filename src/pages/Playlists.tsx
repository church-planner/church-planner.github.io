import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { Icon } from '../icons'
import { spotifyPlaylistId } from '../logic/song'
import { remove, save, uid, useDB } from '../store'
import type { Playlist } from '../types'
import { Empty, Field, Header, Modal } from '../ui'

const link = (id: string) => `https://open.spotify.com/playlist/${id}`

export default function Playlists() {
  const { playlists } = useDB()
  const admin = useIsAdmin()
  const [active, setActive] = useState('')
  const [editing, setEditing] = useState<Playlist | null>(null)
  const [error, setError] = useState('')
  const edit = (item: Playlist | null) => {
    setError('')
    setEditing(item)
  }

  return (
    <>
      <Header title={t('Playlists')}>
        {admin && <button className="primary" onClick={() => edit({ id: '', title: '', spotifyId: '' })}>{t('Add playlist')}</button>}
      </Header>
      <div className="stack playlist-list">
        {!playlists.length && <div className="card"><Empty>{t('No playlists yet.')}</Empty></div>}
        {playlists.map(item => {
          const open = active === item.id
          const valid = /^[A-Za-z0-9]{22}$/.test(item.spotifyId)
          return (
            <section key={item.id} className="card playlist">
              <div className="playlist-heading">
                <Icon name="songs" size={26} />
                <h2>{item.title}</h2>
                {admin && <button className="ghost" onClick={() => edit(item)} aria-label={t('Edit playlist') + ' · ' + item.title}>{t('Edit playlist')}</button>}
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
            if (!title) return setError(t('Enter a playlist title.'))
            if (!spotifyId) return setError(t('Paste a full open.spotify.com playlist link.'))
            if (playlists.some(p => p.id !== editing.id && p.spotifyId === spotifyId))
              return setError(t('This playlist is already in Songs.'))
            save('playlists', { id: editing.id || uid(), title, spotifyId })
            edit(null)
          }}>
            <Field label={t('Title')}>
              <input name="title" required maxLength={100} defaultValue={editing.title} autoFocus />
            </Field>
            <Field label={t('Spotify playlist link')}>
              <input name="url" inputMode="url" required placeholder="https://open.spotify.com/playlist/…"
                defaultValue={editing.spotifyId ? link(editing.spotifyId) : ''} />
            </Field>
            <p className="muted small">{t('Use Share → Copy link in Spotify. Choose a playlist your choir can access.')}</p>
            {error && <p role="alert" className="notice bad">{error}</p>}
            <div className="row">
              <button className="primary">{t('Save')}</button>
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
