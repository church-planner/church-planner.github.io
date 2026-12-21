import { describe, expect, it, vi } from 'vitest'
import { lookupTrack, musicalDetails, trackId, trackLink, type Recording } from '../src/logic/recording'

const id = '7qiZfU4dY1lWllzX7mPBI3'
describe('song metadata', () => {
  it('accepts Spotify track links only and removes tracking data', () => {
    expect(trackId(trackLink(id) + '?si=abc')).toBe(id)
    expect(trackId('https://open.spotify.com/intl-fr/track/' + id)).toBe(id)
    expect(trackId('spotify:track:' + id)).toBe(id)
    expect(trackId('https://open.spotify.com/playlist/' + id)).toBe('')
    expect(trackId('https://example.org/track/' + id)).toBe('')
  })
  it('maps major and minor keys and rounds tempo without guessing missing data', () => {
    expect(musicalDetails({ key: 1, mode: 0, tempo: 95.977 })).toEqual({key:'C#m', bpm:'96'})
    expect(musicalDetails({ key: 0, mode: 1, tempo: 120 })).toEqual({key:'C', bpm:'120'})
    expect(musicalDetails({ key: -1, mode: 1, tempo: 0 })).toEqual({key:'', bpm:''})
  })
  it('keeps Spotify metadata when the audio catalog has no exact match', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ title: 'Test' }))
      .mockResolvedValueOnce(Response.json({ content: [{href: 'other', trackTitle: 'Wrong'}] }))
    vi.stubGlobal('fetch', fetch)
    try {
      const result: Recording = {}
      await lookupTrack(id, new AbortController().signal, data => Object.assign(result, data))
      expect(result.title).toBe('Test')
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally { vi.unstubAllGlobals() }
  })
})
