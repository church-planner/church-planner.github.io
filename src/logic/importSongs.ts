import type { Song } from '../types'
import { trackId, trackLink, musicalDetails } from './recording'
import { spotifyCover } from './song'

type Track = {
  id?: string; type?: string; name?: string; is_local?: boolean
  artists?: { name: string }[]; album?: { images?: { url: string }[] }
}
type Page = { items: { item?: Track | null; track?: Track | null; is_local?: boolean }[]; next: string | null }

export async function playlistSongs(id: string, token: string, signal: AbortSignal) {
  if (!/^[A-Za-z0-9]{22}$/.test(id)) throw Error('invalid')
  const unique = new Map<string, Song>()
  let skipped = 0
  let offset = 0
  while (true) {
    const res = await fetch(`https://api.spotify.com/v1/playlists/${id}/items?limit=50&offset=${offset}`, {
      headers: { Authorization: 'Bearer ' + token }, signal, redirect: 'error', referrerPolicy: 'no-referrer',
    })
    if (!res.ok) throw Error(String(res.status))
    const page: Page = await res.json()
    for (const entry of page.items) {
      const track = entry?.item ?? entry?.track
      const key = track?.id
      if (!key || !/^[A-Za-z0-9]{22}$/.test(key) || track?.type !== 'track' || !track.name ||
          track.is_local || entry.is_local || unique.has(key)) {
        skipped++
        continue
      }
      const cover = spotifyCover(track.album?.images?.[0]?.url)
      unique.set(key, {
        id: 'spotify-' + key, link: trackLink(key), title: track.name, author: '',
        artist: track.artists?.map(a => a.name).join(', ') ?? '', ...(cover ? { cover } : {}),
        key: '', bpm: '', ccli: '', notes: '',
      })
    }
    if (!page.next) break
    if (!page.items.length) throw Error('incomplete')
    offset += page.items.length
  }
  return { songs: [...unique.values()], skipped }
}

// Match recordings by Spotify ID. Never replace a choir arrangement or a manually selected tempo.
export function mergeSongs(library: Song[], incoming: Song[]) {
  const byTrack = new Map(library.map(song => [trackId(song.link ?? ''), song]))
  const ids = new Set(library.map(s => s.id))
  let added = 0, updated = 0
  for (const song of incoming) {
    const key = trackId(song.link ?? '')
    const old = byTrack.get(key)
    if (!old) {
      if (ids.has(song.id)) continue
      library.push({ ...song })
      ids.add(song.id)
      byTrack.set(key, library[library.length - 1])
      added++
    } else {
      let changed = false
      for (const field of ['artist', 'cover', 'key', 'bpm'] as const) {
        if (!old[field] && song[field]) {
          old[field] = song[field]!
          changed = true
        }
      }
      if (changed) updated++
    }
  }
  return { added, updated }
}

// Only look up key and BPM for recordings the library does not already have details for.
export function needsDetails(library: Song[], incoming: Song[]) {
  const known = new Set(library.filter(s => s.key && s.bpm).map(s => trackId(s.link ?? '')))
  return incoming.filter(s => !known.has(trackId(s.link ?? '')))
}

async function read(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (res.status === 429) throw Error('429')
  if (!res.ok) return null
  return res.json()
}

// Batch exact matches, then request audio features only for matching recordings.
export async function enrichSongs(songs: Song[], signal: AbortSignal, progress: (n: number) => void) {
  const api = 'https://api.reccobeats.com/v1/track'
  let done = 0
  try {
    for (let i = 0; i < songs.length; i += 20) {
      const group = songs.slice(i, i + 20)
      const ids = group.map(s => trackId(s.link!)).join(',')
      const data = await read(api + '?ids=' + ids, signal)
      for (const song of group) {
        signal.throwIfAborted()
        const match = data?.content?.find((r: {href: string}) => r.href === song.link)
        if (match && /^[a-f0-9-]{36}$/i.test(match.id)) {
          const features = await read(api + '/' + match.id + '/audio-features', signal)
          if (features?.href === song.link) Object.assign(song, musicalDetails(features))
          await new Promise(resolve => setTimeout(resolve, 220))
        }
        progress(++done)
      }
    }
  } catch {
    // Missing details must not prevent the track list from importing.
    signal.throwIfAborted()
  }
}
