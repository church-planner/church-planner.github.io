import type { PlanItem, Song } from '../types'
import { trackId, trackLink, type Recording } from './recording'
import { songTarget } from './song'

/** Lower case without accents, so "Benediction" finds "Bénédiction". */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Library songs whose title, artist or author contains what was typed; everything when nothing is typed. */
export function findSongs(songs: Song[], query: string, limit = 40): Song[] {
  const q = fold(query)
  const sorted = [...songs].sort((a, b) => a.title.localeCompare(b.title))
  if (!q) return sorted.slice(0, limit)
  const hits = sorted.filter((s) => fold(`${s.title} ${s.artist ?? ''} ${s.author}`).includes(q))
  // Titles that start with the text come first.
  return [...hits.filter((s) => fold(s.title).startsWith(q)), ...hits.filter((s) => !fold(s.title).startsWith(q))].slice(0, limit)
}

/** The web address in what was typed, cleaned up, or '' when it is not a link. */
export function pastedLink(text: string): string {
  const id = trackId(text)
  if (id) return trackLink(id)
  return /^https?:\/\//i.test(text.trim()) ? (songTarget(text)?.href ?? '') : ''
}

/** A song already in the library for this link: the same Spotify recording or the same address. */
export function songByLink(songs: Song[], link: string): Song | undefined {
  const id = trackId(link)
  return songs.find((s) => (id ? trackId(s.link ?? '') === id : !!s.link && songTarget(s.link)?.href === link))
}

/** A new library song from a typed title, optionally with a link and whatever was found about it. */
export function newSong(id: string, title: string, link = '', found: Recording = {}): Song {
  return {
    id,
    title: title.trim().slice(0, 140),
    author: '',
    key: found.key ?? '',
    bpm: found.bpm ?? '',
    ccli: '',
    notes: '',
    ...(found.artist ? { artist: found.artist } : {}),
    ...(found.cover ? { cover: found.cover } : {}),
    ...(link ? { link } : {}),
  }
}

/** Empty section ID means the general Add song button at the end of the plan. */
export function sectionEnd(items: PlanItem[], sectionId: string) {
  if (!sectionId) return items.length
  const header = items.findIndex(i => i.type === 'header' && i.id === sectionId)
  if (header < 0) return -1
  const next = items.findIndex((item, i) => i > header && item.type === 'header')
  return next < 0 ? items.length : next
}
