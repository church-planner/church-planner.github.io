import { describe, expect, it } from 'vitest'
import { socialUrl } from '../src/logic/socials'

describe('social links', () => {
  it('accepts links to the named platform and makes them https', () => {
    expect(socialUrl('facebook', 'facebook.com/mychurch')).toBe('https://facebook.com/mychurch')
    expect(socialUrl('youtube', ' http://www.youtube.com/@mychurch ')).toBe('https://www.youtube.com/@mychurch')
    expect(socialUrl('instagram', 'https://m.instagram.com/mychurch/')).toBe('https://m.instagram.com/mychurch/')
  })
  it('rejects other sites, look-alikes, scripts and bare home pages', () => {
    for (const bad of ['', 'https://evil.example/facebook.com', 'https://facebook.com.evil.example/x',
      'javascript:alert(1)', 'https://user@facebook.com/x', 'https://facebook.com', 'not a link'])
      expect(socialUrl('facebook', bad)).toBe('')
    expect(socialUrl('tiktok', 'https://instagram.com/mychurch')).toBe('')
  })
})
