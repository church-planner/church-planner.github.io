import { describe, expect, it } from 'vitest'
import { sectionEnd, findSongs, newSong, pastedLink, songByLink } from '../src/logic/pickSong'
import type { Song } from '../src/types'

const song = (id: string, title: string, extra: Partial<Song> = {}): Song => ({ id, title, author: '', key: '', bpm: '', ccli: '', notes: '', ...extra })
const track = '7qiZfU4dY1lWllzX7mPBI3'
const library = [
  song('a', 'Way Maker', { artist: 'Sinach', link: `https://open.spotify.com/track/${track}?si=abc` }),
  song('b', 'Bénédiction', { link: 'https://youtu.be/xyz' }),
  song('c', 'Make a Way'),
]

describe('choosing a song for a service', () => {
  it('lists everything in title order when nothing is typed', () => {
    expect(findSongs(library, '').map((s) => s.id)).toEqual(['b', 'c', 'a'])
  })
  it('finds by title or artist, ignoring accents and case, titles that start with the text first', () => {
    expect(findSongs(library, 'benediction').map((s) => s.id)).toEqual(['b'])
    expect(findSongs(library, 'SINACH').map((s) => s.id)).toEqual(['a'])
    expect(findSongs(library, 'way').map((s) => s.id)).toEqual(['a', 'c'])
    expect(findSongs(library, 'nothing like it')).toEqual([])
  })
  it('recognises links and ignores plain titles', () => {
    expect(pastedLink('Way Maker')).toBe('')
    expect(pastedLink(`https://open.spotify.com/intl-fr/track/${track}?si=share`)).toBe(`https://open.spotify.com/track/${track}`)
    expect(pastedLink('https://youtu.be/xyz')).toBe('https://youtu.be/xyz')
    expect(pastedLink('javascript:alert(1)')).toBe('')
  })
  it('reuses a library song with the same recording or address', () => {
    expect(songByLink(library, `https://open.spotify.com/track/${track}`)?.id).toBe('a')
    expect(songByLink(library, 'https://youtu.be/xyz')?.id).toBe('b')
    expect(songByLink(library, 'https://youtu.be/other')).toBeUndefined()
  })
  it('builds a complete song from a title, link and found details', () => {
    expect(newSong('n', '  Goodness of God ', 'https://youtu.be/q', { key: 'G', bpm: '63', artist: 'Bethel' })).toEqual({
      id: 'n', title: 'Goodness of God', author: '', key: 'G', bpm: '63', ccli: '', notes: '', artist: 'Bethel', link: 'https://youtu.be/q',
    })
    expect(newSong('n', 'Typed only')).toEqual({ id: 'n', title: 'Typed only', author: '', key: '', bpm: '', ccli: '', notes: '' })
  })
})

it('keeps songs in their chosen section and rejects deleted sections', () => {
  const items = (['header', 'song', 'header'] as const).map((type, i) => ({
    type, id: String(i), title: ['Worship', 'Song', 'Closing'][i], minutes: 0, notes: '',
  }))
  expect(sectionEnd(items, '0')).toBe(2)
  expect(sectionEnd(items, '2')).toBe(3)
  expect(sectionEnd(items, '')).toBe(3)
  expect(sectionEnd(items, 'gone')).toBe(-1)
})
