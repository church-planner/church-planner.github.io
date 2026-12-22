import { useEffect, useState } from 'react'
import { t } from '../i18n'
import { Icon } from '../icons'
import { useAuth } from '../auth'
import { returningPicker } from '../spotify'
import SpotifyPicker from './SpotifyPicker'
import { sectionEnd, findSongs, fold, newSong, pastedLink, songByLink } from '../logic/pickSong'
import { lookupTrack, trackId, type Recording } from '../logic/recording'
import { songTarget, spotifyCover } from '../logic/song'
import { uid, update, useDB } from '../store'
import type { Song } from '../types'
import { Modal, toast } from '../ui'

function Thumb({ song }: { song: { cover?: string } }) {
  const src = spotifyCover(song.cover)
  return src ? <img src={src} alt="" referrerPolicy="no-referrer" /> : <span className="song-thumb"><Icon name="songs" size={18} /></span>
}

/**
 * Adds songs to one service. One box does three jobs: it searches the library (which holds the
 * songs imported from Spotify playlists), takes a typed title for a new song, or takes a pasted link.
 */
export default function SongPicker({ planId, sectionId, slotId, onClose }: { planId: string; sectionId: string; /** An empty song slot to fill, instead of adding a new line. */ slotId?: string; onClose: () => void }) {
  const db = useDB()
  const auth = useAuth()
  const owner = auth.status === 'member' && auth.role === 'admin' ? auth.userId : ''
  const [spotify, setSpotify] = useState(() => returningPicker(owner, planId) !== undefined)
  const section = db.plans.find(p => p.id === planId)?.items.find(item => item.id === sectionId && item.type === 'header')
  const [text, setText] = useState('')
  const [title, setTitle] = useState<string | null>(null)
  const [found, setFound] = useState<{ link: string; data: Recording; done: boolean }>({ link: '', data: {}, done: true })

  const link = pastedLink(text)
  const existing = link ? songByLink(db.songs, link) : undefined
  const inPlan = new Set(db.plans.find((p) => p.id === planId)?.items.map((i) => i.songId))
  const results = link ? (existing ? [existing] : []) : findSongs(db.songs, text)
  const typed = text.trim()
  const exact = !link && db.songs.some((s) => fold(s.title) === fold(typed))
  const details = found.link === link ? found.data : {}
  const loading = !!link && !existing && !!trackId(link) && !(found.link === link && found.done)
  const linkTitle = title ?? details.title ?? ''

  // A pasted Spotify song link fills in its own title, artist, key and tempo.
  useEffect(() => {
    const id = trackId(link)
    if (!id || existing) return
    const ctl = new AbortController()
    const timer = window.setTimeout(() => ctl.abort(), 7000)
    let active = true
    let data: Recording = {}
    const merge = (more: Recording) => {
      // Keep the first non-empty value for each detail.
      data = { ...Object.fromEntries(Object.entries(more).filter(([, v]) => v)), ...Object.fromEntries(Object.entries(data).filter(([, v]) => v)) }
      if (!ctl.signal.aborted) setFound({ link, data, done: false })
    }
    void lookupTrack(id, ctl.signal, merge).finally(() => {
      window.clearTimeout(timer)
      if (active) setFound({ link, data, done: true })
    })
    return () => {
      window.clearTimeout(timer)
      active = false
      ctl.abort()
    }
  }, [link, existing])

  const add = (song: Song, isNew: boolean) => {
    let inserted = false
    update((d) => {
      const plan = d.plans.find((p) => p.id === planId)
      if (!plan) return
      const slot = slotId ? plan.items.find((i) => i.id === slotId && i.type === 'song') : undefined
      const index = slot ? 0 : sectionEnd(plan.items, sectionId)
      if ((slotId && !slot) || index < 0) return
      inserted = true
      if (isNew) {
        const match = song.link && songByLink(d.songs, song.link)
        if (match) song = match
        else {
          if (d.songs.some(s => s.id === song.id)) song = { ...song, id: uid() }
          d.songs.push(song)
        }
      }
      if (slot) {
        slot.title = song.title
        slot.songId = song.id
      } else plan.items.splice(index, 0, { id: uid(), type: 'song', title: song.title, songId: song.id, minutes: 5, notes: '' })
    })
    if (!inserted) return toast(t('Section no longer available.'))
    toast(t('Added “{title}”.', { title: song.title }))
    if (slotId) return onClose()
    setText('')
    setTitle(null)
  }

  return (
    <Modal title={slotId ? t('Choose the song') : t('Add a song')} onClose={onClose}>
      <div className="stack song-picker">
        {section && <strong>{section.title}</strong>}
        <div className="seg picker-tabs">
          <button className={!spotify ? 'on' : ''} aria-pressed={!spotify} onClick={() => setSpotify(false)}>{t('Library, title or link')}</button>
          <button className={spotify ? 'on' : ''} aria-pressed={spotify} onClick={() => setSpotify(true)}>Spotify</button>
        </div>
        {spotify ? <SpotifyPicker owner={owner} planId={planId} sectionId={sectionId} onSelect={song => {
          const match = songByLink(db.songs, song.link!)
          add(match ?? song, !match)
        }} /> : <>
        <input
          autoFocus
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setTitle(null)
          }}
          placeholder={t('Search, type a title or paste a link')}
          aria-label={t('Search, type a title or paste a link')}
        />

        {link && !existing && (
          <form
            className="stack song-new"
            onSubmit={(e) => {
              e.preventDefault()
              if (!linkTitle.trim() || loading) return
              const id = trackId(link)
              add(newSong(id && !db.songs.some((s) => s.id === 'spotify-' + id) ? 'spotify-' + id : uid(), linkTitle, link, details), true)
            }}
          >
            <div className="row">
              <Thumb song={details} />
              <div className="grow">
                <strong>{t('New song from this link')}</strong>
                <div className="muted small">
                  {loading ? t('Getting song details…') : [songTarget(link)?.label, details.artist, details.key && t('Key {key}', { key: details.key })].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
            <input value={linkTitle} onChange={(e) => setTitle(e.target.value)} placeholder={t('Song title')} aria-label={t('Song title')} required maxLength={140} />
            <button className="primary" disabled={loading || !linkTitle.trim()}>{t('Add to service')}</button>
          </form>
        )}

        {results.length > 0 && (
          <ul className="song-results">
            {results.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => add(s, false)}>
                  <Thumb song={s} />
                  <span className="grow">
                    <strong>{s.title}</strong>
                    <small>
                      {[s.artist || s.author, s.key && t('Key {key}', { key: s.key }), songTarget(s.link)?.label].filter(Boolean).join(' · ')}
                      {inPlan.has(s.id) && <em> · {t('Already in this service')}</em>}
                    </small>
                  </span>
                  <span aria-hidden="true">+</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {!link && typed && !exact && (
          <button type="button" className="song-create" onClick={() => add(newSong(uid(), typed), true)}>
            + {t('Add “{title}” as a new song', { title: typed })}
          </button>
        )}
        {!link && !typed && db.songs.length === 0 && <p className="muted small">{t('No songs yet. Type a title or paste a link to add one.')}</p>}

        </>}
        <div className="spread">
          <a className="small" href="#/songs/playlists" onClick={onClose}>{t('Import songs from a Spotify playlist')}</a>
          <button type="button" onClick={onClose}>{t('Done')}</button>
        </div>
      </div>
    </Modal>
  )
}
