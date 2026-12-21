import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { connectSpotify, resumeSpotify, spotifyToken, disconnectSpotify } from '../spotify'
import { flushNow, unsavedCount, useDB } from '../store'
import { playlistSongs, enrichSongs } from '../logic/importSongs'
import { newSong, songByLink } from '../logic/pickSong'
import { trackLink } from '../logic/recording'
import { spotifyCover } from '../logic/song'
import type { Song } from '../types'

type Result = { id:string; name:string; artists?:{ name:string }[]; album?:{ images?:{ url:string }[] } }
type Props = { owner:string; planId:string; sectionId:string; onSelect:(song:Song) => void }

export default function SpotifyPicker({ owner, planId, sectionId, onSelect }: Props) {
  const { songs, plans } = useDB()
  const [connected, setConnected] = useState(!!spotifyToken(owner))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('')
  const [list, setList] = useState<Result[]>([])
  const [tracks, setTracks] = useState<Song[]>([])
  const [more, setMore] = useState<{ term:string; offset:number } | null>(null)
  const job = useRef<AbortController | null>(null)
  const added = new Set(plans.find(p => p.id === planId)?.items.map(item => item.songId))

  async function run(task: (signal:AbortSignal) => Promise<void>) {
    if (job.current || !owner) return
    const ctl = new AbortController()
    job.current = ctl
    setBusy(true)
    setMessage('')
    try {
      await task(ctl.signal)
    } catch (err) {
      if (ctl.signal.aborted) return
      const code = err instanceof Error ? err.message : ''
      if (code === '401') { disconnectSpotify(); setConnected(false) }
      setMessage(code === '429' ? t('Spotify is busy. Try again later.') :
        t('Spotify unavailable. Check your access or paste a song link instead.'))
    } finally {
      job.current = null
      setBusy(false)
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      const callback = resumeSpotify(owner)
      if (callback) void run(async signal => {
        await callback.authorize(signal)
        setConnected(true)
      })
    }, 0)
    return () => { clearTimeout(timer); job.current?.abort() }
  }, [owner])

  const token = () => {
    const value = spotifyToken(owner)
    if (!value) throw Error('401')
    return value
  }
  const browse = (term:string, offset = 0) => run(async signal => {
    const path = term ? 'search?' + new URLSearchParams({ type:'track', q:term, limit:'10', offset:String(offset) })
      : 'me/playlists?limit=10&offset=' + offset
    const res = await fetch('https://api.spotify.com/v1/' + path, {
      headers: { Authorization: 'Bearer ' + token() }, signal, redirect:'error', referrerPolicy:'no-referrer',
    })
    if (!res.ok) throw Error(String(res.status))
    const data = await res.json()
    const page = term ? data.tracks : data
    const rows: Result[] = page.items.filter((r: Result) => r && /^[A-Za-z0-9]{22}$/.test(r.id))
    setMore(page.next ? {term, offset:offset + page.items.length} : null)
    setList(term ? [] : rows)
    setTracks(term ? rows.map(r => newSong('spotify-' + r.id, r.name, trackLink(r.id), {
      artist:r.artists?.map(a => a.name).join(', '), cover:spotifyCover(r.album?.images?.[0]?.url),
    })) : [])
    if (!rows.length) setMessage(t('No matches.'))
  })

  return <div className="stack spotify-picker">
    {!connected ? <button className="primary" disabled={busy} onClick={() => void run(async signal => {
      if (await flushNow() !== 'saved' || unsavedCount()) {
        setMessage(t('Save pending changes before connecting to Spotify.'))
        return
      }
      signal.throwIfAborted()
      await connectSpotify(owner, '', { planId, sectionId })
    })}>{t('Connect Spotify')}</button> : <>
      <form className="row" onSubmit={e => { e.preventDefault(); if (query.trim()) void browse(query.trim()) }}>
        <input className="grow" aria-label={t('Song or artist')} placeholder={t('Song or artist')} value={query} onChange={e => setQuery(e.target.value)} />
        <button className="primary" disabled={busy || !query.trim()}>{t('Search Spotify')}</button>
      </form>
      <button disabled={busy} onClick={() => void browse('')}>{t('My Spotify playlists')}</button>
    </>}
    {busy && <div role="status">{t('Loading…')}</div>}
    {message && <p className="notice" role="status">{message}</p>}
    {connected && <ul className="song-results">
      {list.map(r => <li key={r.id}><button disabled={busy} onClick={() => void run(async signal => {
        const page = await playlistSongs(r.id, token(), signal)
        setList([])
        setMore(null)
        setTracks(page.songs)
        if (!page.songs.length) setMessage(t('No matches.'))
      })}>{r.name} ›</button></li>)}
      {tracks.map(song => {
        const existing = songByLink(songs, song.link!)
        return <li key={song.id}>
          <button disabled={busy} onClick={() => void run(async signal => {
            const selected = { ...song }
            if (!existing) await enrichSongs([selected], signal, () => {})
            signal.throwIfAborted()
            onSelect(existing ?? selected)
          })}>
            {song.cover && <img alt="" src={song.cover} referrerPolicy="no-referrer" />}
            <span className="grow"><strong>{song.title}</strong><small>{song.artist}
              {added.has(existing?.id ?? song.id) && <em> · {t('Already in this service')}</em>}
            </small></span><span aria-hidden="true">+</span>
          </button>
        </li>
      })}
    </ul>}
    {connected && more && <button disabled={busy} onClick={() => void browse(more.term, more.offset)}>{t('Next results')}</button>}
  </div>
}
