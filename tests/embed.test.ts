import { describe, expect, it } from 'vitest'
import { embedFor } from '../src/logic/embed'

describe('in-app player', () => {
  it('plays YouTube and Spotify links inside the app', () => {
    expect(embedFor('https://youtu.be/TE7ksbmovgo?si=abc')?.src).toBe('https://www.youtube-nocookie.com/embed/TE7ksbmovgo?autoplay=1&playsinline=1&rel=0')
    expect(embedFor('https://www.youtube.com/watch?v=UZ_Hvth9xjU&list=RD')?.src).toContain('/embed/UZ_Hvth9xjU?')
    expect(embedFor('https://open.spotify.com/track/1kskzesYx4rKABh3cDANGq')?.src).toBe('https://open.spotify.com/embed/track/1kskzesYx4rKABh3cDANGq')
  })
  it('refuses anything else', () => {
    for (const bad of [undefined, '', 'javascript:alert(1)', 'https://evil.example/watch?v=TE7ksbmovgo', 'https://youtube.com/playlist?list=PL1', 'https://youtu.be/"><script>', 'https://music.apple.com/us/album/x/1'])
      expect(embedFor(bad)).toBeNull()
  })
})
