import { spotifyCover } from './song'

export function trackId(value: string) {
  const match = /^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(?:embed\/)?track\/)([a-zA-Z0-9]{22})\/?(?:[?#].*)?$/.exec(value.trim())
  return match?.[1] ?? ''
}

export const trackLink = (id: string) => 'https://open.spotify.com/track/' + id
const notes = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

export function musicalDetails({ key, mode, tempo }: { key: number; mode: number; tempo: number }) {
  return {
    key: Number.isInteger(key) && notes[key] && (mode === 0 || mode === 1) ? notes[key] + (mode === 0 ? 'm' : '') : '',
    bpm: Number.isFinite(tempo) && tempo >= 1 ? String(Math.round(tempo)) : '',
  }
}

export type Recording = { title?: string; artist?: string; cover?: string; key?: string; bpm?: string }

async function json(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error('Track lookup unavailable')
  return res.json()
}

// Never match by title alone: a live arrangement may use a different key and tempo.
export async function lookupTrack(id: string, signal: AbortSignal, report: (data: Recording) => void) {
  if (!/^[a-zA-Z0-9]{22}$/.test(id)) return
  const link = trackLink(id)
  const api = 'https://api.reccobeats.com/v1/track'
  await Promise.allSettled([
    json('https://open.spotify.com/oembed?url=' + encodeURIComponent(link), signal).then(data => {
      report({ title: typeof data.title === 'string' ? data.title.trim() : '', cover: spotifyCover(data.thumbnail_url) })
    }),
    json(api + '?ids=' + id, signal).then(async data => {
      const track = data.content?.find((row: { href: string }) => row.href === link)
      if (!track) return
      const artist = track.artists?.map((a: { name: string }) => a.name).filter(Boolean).join(', ')
      report({ artist, title: typeof track.trackTitle === 'string' ? track.trackTitle : '' })
      if (!/^[a-f0-9-]{36}$/i.test(track.id)) return
      const features = await json(api + '/' + track.id + '/audio-features', signal)
      if (features.href === link) report(musicalDetails(features))
    }),
  ])
}
