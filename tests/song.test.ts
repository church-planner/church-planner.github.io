import { describe, expect, it } from 'vitest'
import { songTarget, spotifyPlaylistId, spotifyCover } from '../src/logic/song'

describe('song links', () => {
  it('recognises the three services and builds the address that opens their app', () => {
    expect(songTarget('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x')).toMatchObject({ label: 'Spotify', app: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' })
    expect(songTarget('https://www.youtube.com/watch?v=abc123')).toMatchObject({ label: 'YouTube', app: 'youtube://www.youtube.com/watch?v=abc123' })
    expect(songTarget('https://youtu.be/abc123')).toMatchObject({ label: 'YouTube' })
    expect(songTarget('https://music.apple.com/us/album/x/123?i=456')).toMatchObject({ label: 'Apple Music', app: 'music://music.apple.com/us/album/x/123?i=456' })
  })
  it('falls back to a plain link for any other website', () => {
    expect(songTarget('https://example.org/song')).toEqual({ label: 'Listen', href: 'https://example.org/song', app: '' })
  })
  it('refuses anything that is not a web address, so a stored value can never run script', () => {
    for (const bad of ['', undefined, 'not a link', 'javascript:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'spotify:track:1'])
      expect(songTarget(bad)).toBeNull()
  })
  it('is not fooled by look-alike hosts', () => {
    expect(songTarget('https://open.spotify.com.evil.example/track/1')?.label).toBe('Listen')
    expect(songTarget('https://evil.example/?u=youtube.com')?.label).toBe('Listen')
  })
})

describe('Spotify playlists', () => {
  const id = '37i9dQZF1DXcBWIGoYBM5M'
  it('keeps only the ID from share, international, embed and URI formats', () => {
    for (const prefix of ['', 'intl-fr/', 'embed/'])
      expect(spotifyPlaylistId(`https://open.spotify.com/${prefix}playlist/${id}?si=test&pt=private`)).toBe(id)
    expect(spotifyPlaylistId('spotify:playlist:' + id)).toBe(id)
  })
  it('rejects tracks, non-Spotify hosts and incomplete links', () => {
    expect(spotifyPlaylistId('https://open.spotify.com/track/' + id)).toBeNull()
    expect(spotifyPlaylistId('https://example.com/playlist/' + id)).toBeNull()
    expect(spotifyPlaylistId('https://open.spotify.com/playlist/123')).toBeNull()
  })
})

it('accepts Spotify cover art and ignores missing or unrelated images', () => {
  const url = 'https://i.scdn.co/image/example'
  expect(spotifyCover(url)).toBe(url)
  expect(spotifyCover(undefined)).toBeUndefined()
  expect(spotifyCover('https://i.scdn.co.example.com/image/example')).toBeUndefined()
  expect(spotifyCover('http://i.scdn.co/image/example')).toBeUndefined()
})
