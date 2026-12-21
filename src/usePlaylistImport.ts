import { useEffect, useRef, useState } from 'react'
import { useAuth } from './auth'
import { t } from './i18n'
import { enrichSongs, mergeSongs, playlistSongs } from './logic/importSongs'
import { connectSpotify, disconnectSpotify, resumeSpotify, spotifyToken } from './spotify'
import { flushNow, unsavedCount, update } from './store'

export function usePlaylistImport() {
  const auth = useAuth()
  const owner = auth.status === 'member' && auth.role === 'admin' ? auth.userId : ''

  const [setup, setSetup] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const job = useRef<AbortController | null>(null)
  const connected = !!spotifyToken(owner)

  async function run(id: string, authorize?: (signal: AbortSignal) => Promise<string>) {
    if (!owner || job.current) return
    window.scrollTo(0, 0)
    if (!authorize && !spotifyToken(owner)) {
      setSetup(id)
      setMessage('')
      return
    }
    const controller = new AbortController()
    job.current = controller
    const signal = controller.signal
    setBusy(true)
    setMessage(t('Reading Spotify playlist…'))
    try {
      const token = authorize ? await authorize(signal) : spotifyToken(owner)
      const { songs, skipped } = await playlistSongs(id, token, signal)
      signal.throwIfAborted()
      if (!songs.length) return setMessage(t('No importable songs found.'))
      const progress = (n: number) => setMessage(t('Checking key and BPM: {n} of {total}. Keep this page open.', { n, total: songs.length }))
      progress(0)
      await enrichSongs(songs, signal, progress)
      signal.throwIfAborted()
      let counts = { added: 0, updated: 0 }
      let missing = 0
      update(d => {
        if (!d.playlists.some(p => p.spotifyId === id)) throw Error('removed')
        counts = mergeSongs(d.songs, songs)
        const imported = new Set(songs.map(s => s.link))
        missing = d.songs.filter(s => imported.has(s.link) && (!s.key || !s.bpm)).length
      })
      setMessage(t('Saving…'))
      const result = await flushNow()
      if (signal.aborted) return
      setMessage(result === 'saved'
        ? t('Added {added}, updated {updated}, unchanged {same}, skipped {skipped}. Missing key or BPM: {missing}.', {
            ...counts, same: songs.length - counts.added - counts.updated, skipped, missing,
          })
        : t('Sync incomplete. Check Songs before retrying.'))
    } catch (e) {
      if (signal.aborted) return
      const status = e instanceof Error ? e.message : ''
      if (status === '401') disconnectSpotify()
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
      if (callback) void run(callback.playlist, callback.authorize)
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

  return { busy, message, setup, connect, connected, run,
    dismiss: () => { setSetup(''); setMessage('') },
    disconnect: () => { disconnectSpotify(); setMessage(t('Spotify disconnected.')) } }
}
