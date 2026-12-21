import { describe, expect, it } from 'vitest'
import { youtubeThumb } from '../src/logic/embed'
import { nextSetlist, songUsage } from '../src/logic/library'
import type { Plan, Song } from '../src/types'

const song = (id: string): Song => ({ id, title: id, author: '', key: '', bpm: '', ccli: '', notes: '' })
const plan = (date: string, ids: string[]): Plan => ({
  id: date, date, time: '09:00', title: 'Service', series: '', assignments: [],
  items: [{ id: 'h', type: 'header', title: 'Worship', minutes: 0, notes: '' }, ...ids.map((s) => ({ id: s + date, type: 'song' as const, title: s, songId: s, minutes: 5, notes: '' }))],
})

describe('song library', () => {
  const today = '2026-12-21'
  const plans = [plan('2026-12-13', ['a', 'b']), plan('2026-12-20', ['a']), plan('2026-12-23', []), plan('2026-12-27', ['c', 'gone', 'a']), plan('2026-12-25', ['b'])]

  it('counts past use and finds the next date', () => {
    const u = songUsage(plans, today)
    expect(u.get('a')).toEqual({ count: 2, last: '2026-12-20', next: '2026-12-27' })
    expect(u.get('b')).toEqual({ count: 1, last: '2026-12-13', next: '2026-12-25' })
    expect(u.get('c')).toEqual({ count: 0, last: '', next: '2026-12-27' })
  })

  it('picks the nearest service that has songs, skipping deleted songs', () => {
    const set = nextSetlist(plans, ['a', 'b', 'c'].map(song), today)
    expect(set?.plan.date).toBe('2026-12-25')
    expect(set?.songs.map((s) => s.id)).toEqual(['b'])
    expect(nextSetlist([plan('2026-12-27', ['gone'])], [song('a')], today)).toBeNull()
  })

  it('only makes pictures for YouTube links', () => {
    expect(youtubeThumb('https://youtu.be/TE7ksbmovgo?si=abc')).toBe('https://i.ytimg.com/vi/TE7ksbmovgo/mqdefault.jpg')
    expect(youtubeThumb('https://open.spotify.com/track/1kskzesYx4rKABh3cDANGq')).toBeUndefined()
    expect(youtubeThumb('https://evil.example/watch?v=TE7ksbmovgo')).toBeUndefined()
  })
})
