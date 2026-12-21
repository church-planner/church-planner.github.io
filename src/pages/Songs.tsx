import Playlists from './Playlists'
import { useIsAdmin } from '../auth'
import { lookupTrack, trackId, trackLink, type Recording } from '../logic/recording'
import { spotifyCover } from '../logic/song'
import { useEffect, useState } from 'react'
import { t } from '../i18n'
import { remove, save, uid, useDB } from '../store'
import type { Song } from '../types'
import { Empty, Field, Header, Modal, SongLink, fmtDate, formData, fullName } from '../ui'

const blank = (): Song => ({ id: uid(), title: '', author: '', key: '', bpm: '', ccli: '', notes: '', link: '', lead: '', timeSignature: '' })

export default function Songs({ playlists }: { playlists: boolean }) {
  return (
    <>
      <nav className="library-switch" aria-label={t('Songs')}>
        <a href="#/songs" aria-current={!playlists ? 'page' : undefined}>{t('Songs')}</a>
        <a href="#/songs/playlists" aria-current={playlists ? 'page' : undefined}>{t('Playlists')}</a>
      </nav>
      {playlists ? <Playlists /> : <SongLibrary />}
    </>
  )
}

function SongLibrary() {
  const db = useDB()
  const [q, setQ] = useState('')
  const [loadingTrack, setLoadingTrack] = useState(false)
  const [editing, setEditing] = useState<Song | null>(null)
  const isNew = editing ? !db.songs.some((s) => s.id === editing.id) : false

  // Most recent plan date each song was scheduled in, and how many times.
  const usage = new Map<string, { count: number; last: string }>()
  for (const plan of db.plans)
    for (const item of plan.items)
      if (item.songId) {
        const u = usage.get(item.songId) ?? { count: 0, last: '' }
        usage.set(item.songId, { count: u.count + 1, last: plan.date > u.last ? plan.date : u.last })
      }

  const needle = q.trim().toLowerCase()
  const list = db.songs
    .filter((s) => !needle || `${s.title} ${s.artist ?? ''} ${s.author}`.toLowerCase().includes(needle))
    .sort((a, b) => a.title.localeCompare(b.title))

  return (
    <>
      <Header title={t('Songs')}>
        <button className="primary admin-only" onClick={() => setEditing(blank())}>
          {t('Add song')}
        </button>
      </Header>
      <div className="row" style={{ marginBottom: '1rem' }}>
        <input className="grow" placeholder={t('Search title, artist or author')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="card table-wrap song-library">
        {list.length === 0 ? (
          <Empty>{db.songs.length ? t('No matches.') : t('No songs yet.')}</Empty>
        ) : (
          <>
          <ul className="mobile-songs">
            {list.map(s => (
              <li key={s.id}>
                <button onClick={() => setEditing(s)}>
                  <SongCover url={s.cover} />
                  <strong>{s.title}</strong>
                  <small>{[s.artist || s.author, s.bpm && s.bpm + ' ' + t('BPM'), s.lead].filter(Boolean).join(' · ')}</small>
                </button>
                {s.key && <b>{s.key}</b>}
                <SongLink url={s.link} />
              </li>
            ))}
          </ul>
          <table>
            <thead>
              <tr>
                <th>{t('Title')}</th>
                <th>{t('Artist / author')}</th>
                <th>{t('Key')}</th>
                <th>{t('BPM')}</th>
                <th>{t('Lead')}</th>
                <th>{t('Listen')}</th>
                <th>{t('Last scheduled')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} className="click" onClick={() => setEditing(s)}>
                  <td>
                    <SongCover url={s.cover} />
                    <strong>{s.title}</strong>
                  </td>
                  <td>{s.artist || s.author}</td>
                  <td>{s.key}</td>
                  <td>{s.bpm}</td>
                  <td>{s.lead}</td>
                  <td>
                    <SongLink url={s.link} />
                  </td>
                  <td>{fmtDate(usage.get(s.id)?.last ?? '') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></>
        )}
      </div>

      {editing && (
        <Modal title={isNew ? t('Add song') : t('Edit song')} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const fields = formData(e)
              const id = trackId(fields.link)
              if (id) fields.link = trackLink(id)
              save('songs', { ...editing, ...fields })
              setEditing(null)
            }}
          >
            <RecordingFields key={editing.id} song={editing} setBusy={setLoadingTrack} busy={loadingTrack} />
            <Field label={t('Lead singer')}>
              <input name="lead" list="lead-names" defaultValue={editing.lead ?? ''} />
              <datalist id="lead-names">
                {db.people.filter((p) => p.status !== 'inactive').map((p) => (
                  <option key={p.id} value={fullName(p)} />
                ))}
              </datalist>
            </Field>
            <Field label={t('Time signature')}>
              <input name="timeSignature" placeholder="4/4" defaultValue={editing.timeSignature ?? ''} />
            </Field>
            <div className="full">
              <Field label={t('CCLI number')}>
                <input name="ccli" defaultValue={editing.ccli} />
              </Field>
            </div>
            <div className="full">
              <Field label={t('Rehearsal notes (arrangement, parts, what to watch for)')}>
                <textarea name="notes" rows={3} defaultValue={editing.notes} />
              </Field>
            </div>
            <div className="form-actions">
              {isNew ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (confirm(t('Delete "{title}"? Past plans keep the song title.', { title: editing.title }))) {
                      remove('songs', editing.id)
                      setEditing(null)
                    }
                  }}
                >
                  {t('Delete')}
                </button>
              )}
              <button disabled={loadingTrack} className="primary">{t('Save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}

function SongCover({ url }: { url?: string }) {
  const [missing, setMissing] = useState('')
  const src = spotifyCover(url)
  return src && src !== missing ? (
    <img className="song-cover" src={src} referrerPolicy="no-referrer" alt="" loading="lazy" onError={() => setMissing(src)} />
  ) : null
}

function RecordingFields({ song, busy, setBusy }: { song: Song; busy: boolean; setBusy: (value: boolean) => void }) {
  const admin = useIsAdmin()
  const [url, setUrl] = useState(song.link ?? '')
  const [manual, setManual] = useState<Recording>({})
  const [result, setResult] = useState<Recording>({})

  const id = trackId(url)
  const original = trackId(song.link ?? '')
  const same = id === original
  const cover = result.cover || (same ? spotifyCover(song.cover) : '')

  useEffect(() => {
    if (!admin || !id) return
    const ctl = new AbortController()
    let active = true
    setBusy(true)
    const timer = window.setTimeout(() => ctl.abort(), 8000)
    void lookupTrack(id, ctl.signal, data => {
      if (active) setResult(old => ({ ...old, ...data, title: old.title || data.title }))
    }).finally(() => {
      window.clearTimeout(timer)
      if (active) setBusy(false)
    })
    return () => {
      active = false
      setBusy(false)
      ctl.abort()
      window.clearTimeout(timer)
    }
  }, [id, admin, setBusy])

  const field = (name: 'title' | 'artist' | 'key' | 'bpm') => ({
    name,
    value: manual[name] ?? ((name === 'artist' && !same ? '' : song[name]) || result[name] || ''),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const text = e.target.value
      setManual(current => ({ ...current, [name]: text }))
    },
  })

  return (
    <>
      <div className="full">
        <Field label={t('Link to listen (Spotify, Apple Music or YouTube)')}>
          <input name="link" type="url" inputMode="url" placeholder="https://…" autoFocus={admin} value={url}
            onChange={e => {
              const value = e.target.value
              if (id !== trackId(value)) {
                setResult({})
                setBusy(false)
              }
              setUrl(value)
            }} />
        </Field>
      </div>
      <input type="hidden" name="cover" value={cover || ''} />
      <div className="full recording-info">
        <SongCover url={cover} />
        <div>
          <Field label={t('Title')}><input {...field('title')} required /></Field>
          <Field label={t('Artist')}><input {...field('artist')} /></Field>
        </div>
      </div>
      <Field label={t('Key we sing it in')}><input {...field('key')} /></Field>
      <Field label={t('Tempo (BPM)')}><input {...field('bpm')} inputMode="numeric" /></Field>
      {admin && id && <div role="status" className="full muted small">
        {busy ? t('Looking up this recording…') :
          result.key && result.bpm ? t('Recording key and BPM from ReccoBeats. Adjust for your choir.') :
          t('Some details are unavailable. You can fill them in manually.')}
      </div>}
      <div className="full">
        <Field label={t('Author')}><input name="author" defaultValue={song.author} /></Field>
      </div>
    </>
  )
}
