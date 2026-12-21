import { describe, expect, it } from 'vitest'
import { latestFromOthers, linkify, shortLink, threads } from '../src/logic/chat'

const m = (id: string, at: string, replyTo?: string, uid = 'u1') => ({ id, at, text: id, by: 'A', uid, ...(replyTo ? { replyTo } : {}) })

describe('chat', () => {
  it('orders first messages by time and nests replies under them', () => {
    const list = threads([m('b', '2026-12-21T10:00:00Z'), m('r2', '2026-12-21T12:00:00Z', 'a'), m('a', '2026-12-21T09:00:00Z'), m('r1', '2026-12-21T11:00:00Z', 'a'), m('lost', '2026-12-21T11:00:00Z', 'gone')])
    expect(list.map((t) => t.root.id)).toEqual(['a', 'b'])
    expect(list[0].replies.map((r) => r.id)).toEqual(['r1', 'r2'])
  })
  it('makes only web links clickable and leaves trailing punctuation out', () => {
    expect(linkify('See https://youtube.com/playlist?list=abc, thanks')).toEqual([
      { text: 'See ' }, { text: 'https://youtube.com/playlist?list=abc', url: 'https://youtube.com/playlist?list=abc' }, { text: ', thanks' },
    ])
    expect(linkify('javascript:alert(1) and https://user:pw@evil.example/x').every((p) => !p.url)).toBe(true)
  })
  it('finds the newest message from someone else', () => {
    expect(latestFromOthers([m('a', '2026-12-21T09:00:00Z', undefined, 'me'), m('b', '2026-12-21T08:00:00Z', undefined, 'you')], 'me')).toBe('2026-12-21T08:00:00Z')
  })
})

describe('chat links', () => {
  it('shows a short form of a long link', () => {
    expect(shortLink('https://www.youtube.com/playlist?list=PL3WdzhSQb65JQ1FL1aJXp0AXHKA1sPiO8&si=abc')).toBe('youtube.com/playlist')
    expect(shortLink('https://example.org/')).toBe('example.org')
    expect(shortLink('https://example.org/a/very/long/path/that/keeps/going/and/going').length).toBe(34)
    expect(shortLink('not a link')).toBe('not a link')
  })
})
