import { useEffect, useRef, useState } from 'react'
import { useAuth } from './auth'
import { t } from './i18n'
import { enrichSongs, mergeSongs, needsDetails, playlistSongs } from './logic/importSongs'
import { connectSpotify, disconnectSpotify, resumeSpotify, spotifyToken } from './spotify'
import { flushNow, unsavedCount, update, useDB } from './store'
import type { Song } from './types'

const valid = (id: string) => /^[A-Za-z0-9]{22}$/.test(id)
let lastRead = 0

export function usePlaylistImport() {
  const auth = useAuth()
  const owner = auth.status === 'member' && auth.role === 'admin' ? auth.userId : ''

  const [setup, setSetup] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const job = useRef<AbortController | null>(null)
  const connected = !!spotifyToken(owner)
  const db = useDB()
  const latest = useRef(db)
  latest.current = db
  const saved = () => latest.current.playlists.map(p => p.spotifyId).filter(valid)

  // auto: a quiet refresh on opening the page; it never asks to connect and never reports a failure.
  async function run(target: string | string[], authorize?: (signal: AbortSignal) => Promise<string>, auto = false) {
    const ids = [...new Set(typeof target === 'string' ? [target] : target)]
    if (!owner || job.current || !ids.length) return
    if (!auto) window.scrollTo(0, 0)
    if (!authorize && !spotifyToken(owner)) {
      if (auto) return
      setSetup(ids[0])
      setMessage('')
      return
    }
    const controller = new AbortController()
    job.current = controller
    const signal = controller.signal
    setBusy(true)
    if (!auto) setMessage(t('Reading Spotify playlist…'))
    try {
      const token = authorize ? await authorize(signal) : spotifyToken(owner)
      const lists = new Map<string, Song[]>()
      let skipped = 0, unread = 0
      for (const id of ids) {
        try {
          const result = await playlistSongs(id, token, signal)
          lists.set(id, result.songs)
          skipped += result.skipped
        } catch (e) {
          const status = e instanceof Error ? e.message : ''
          if (ids.length === 1 || signal.aborted || status === '401' || status === '429') throw e
          unread++
        }
      }
      signal.throwIfAborted()
      if (!lists.size) throw Error('unread')
      const all = () => [...new Map([...lists.values()].flat().map(s => [s.link, s])).values()]
      let songs = all()
      if (!songs.length) return setMessage(auto ? '' : t('No importable songs found.'))
      const lookups = needsDetails(latest.current.songs, songs)
      if (lookups.length) {
        const progress = (n: number) => setMessage(t('Checking key and BPM: {n} of {total}. Keep this page open.', { n, total: lookups.length }))
        progress(0)
        await enrichSongs(lookups, signal, progress)
        signal.throwIfAborted()
      }
      let counts = { added: 0, updated: 0 }
      let missing = 0
      update(d => {
        for (const id of [...lists.keys()]) if (!d.playlists.some(p => p.spotifyId === id)) lists.delete(id)
        if (!lists.size) throw Error('removed')
        songs = all()
        counts = mergeSongs(d.songs, songs)
        const imported = new Set(songs.map(s => s.link))
        missing = d.songs.filter(s => imported.has(s.link) && (!s.key || !s.bpm)).length
      })
      lastRead = Date.now()
      if (auto && !counts.added && !counts.updated) return setMessage('')
      setMessage(t('Saving…'))
      const result = await flushNow()
      if (signal.aborted) return
      setMessage((result === 'saved'
        ? t('Added {added}, updated {updated}, unchanged {same}, skipped {skipped}. Missing key or BPM: {missing}.', {
            ...counts, same: songs.length - counts.added - counts.updated, skipped, missing,
          })
        : t('Sync incomplete. Check Songs before retrying.')) + (unread ? ' ' + t('Some playlists could not be read.') : ''))
    } catch (e) {
      if (signal.aborted) return
      const status = e instanceof Error ? e.message : ''
      if (status === '401') disconnectSpotify()
      if (auto) return setMessage('')
      setMessage(status === '403' ? t('Check Spotify User Management, the app owner’s Premium subscription and playlist access.') :
        status === '429' ? t('Spotify is busy. Try again later.') :
        status === '401' ? t('Spotify connection expired or cancelled. Choose Import songs to reconnect.') :
        t('Could not import. Check your connection and Spotify playlist access.'))
    } finally {
      job.current = null
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!owner) return
    // Defer the single-use code exchange until after React's development remount.
    const timer = setTimeout(() => {
      const callback = resumeSpotify(owner)
      // One Spotify sign-in refreshes every saved playlist, not only the one that asked for it.
      if (callback) void run([callback.playlist, ...saved()], callback.authorize)
      else if (Date.now() - lastRead > 300000) void run(saved(), undefined, true)
    }, 0)
    return () => { clearTimeout(timer); job.current?.abort() }
  }, [owner])

  async function connect() {
    if (!owner || !setup) return
    setBusy(true)
    try {
      if (await flushNow() !== 'saved' || unsavedCount()) {
        setMessage(t('Save pending changes before connecting to Spotify.'))
        return
      }
      await connectSpotify(owner, setup)
    } catch {
      setMessage(t('Could not connect to Spotify. Try again.'))
    } finally { setBusy(false) }
  }

  return { busy, message, setup, connect, connected, run, refreshAll: () => run(saved()),
    dismiss: () => { setSetup(''); setMessage('') },
    disconnect: () => { disconnectSpotify(); setMessage(t('Spotify disconnected.')) } }
}
