import { describe, expect, it } from 'vitest'
import { latestFromOthers, linkify, seenBy, shortLink, talkColors, TALK_COLORS, threads } from '../src/logic/chat'

const m = (id: string, at: string, replyTo?: string, uid = 'u1') => ({ id, at, text: id, by: 'A', uid, ...(replyTo ? { replyTo } : {}) })

describe('chat', () => {
  it('orders first messages by time and nests replies under them', () => {
    const list = threads([m('b', '2026-12-21T10:00:00Z'), m('r2', '2026-12-21T12:00:00Z', 'a'), m('a', '2026-12-21T09:00:00Z'), m('r1', '2026-12-21T11:00:00Z', 'a'), m('lost', '2026-12-21T11:00:00Z', 'gone')])
    expect(list.map((t) => t.root.id)).toEqual(['a', 'b'])
    expect(list[0].replies.map((r) => r.id)).toEqual(['r1', 'r2'])
  })
  it('gives each conversation with replies its own color, in turn', () => {
    const list = threads([m('a', '2026-12-21T09:00:00Z'), m('b', '2026-12-21T10:00:00Z'), m('c', '2026-12-21T11:00:00Z'), m('r1', '2026-12-21T12:00:00Z', 'a'), m('r2', '2026-12-21T12:00:00Z', 'c')])
    const colors = talkColors(list)
    expect([...colors.keys()]).toEqual(['a', 'c'])
    expect(colors.get('a')).toBe(TALK_COLORS[0])
    expect(colors.get('c')).toBe(TALK_COLORS[1])
  })
  it('lists who opened the chat after a message, never its author', () => {
    const reads = [{ user_id: 'u1', person_id: 'p1', seen_at: '2026-12-21T12:00:00Z' }, { user_id: 'u2', person_id: 'p2', seen_at: '2026-12-21T12:00:00Z' }, { user_id: 'u3', person_id: 'p3', seen_at: '2026-12-21T08:00:00Z' }]
    expect(seenBy(m('a', '2026-12-21T09:00:00Z'), reads)).toEqual(['p2'])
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

import { mentionMatches, mentionParts, mentionQuery } from '../src/logic/chat'
describe('@name in chat', () => {
  const names = ['Claudia Umba', 'Claudia Umba Kasongo', 'Grady Ilunga']
  it('highlights known names only, longest first', () => {
    expect(mentionParts('Hi @claudia umba kasongo and @Grady Ilunga!', names)).toEqual([
      { text: 'Hi ' }, { text: '@claudia umba kasongo', who: 'Claudia Umba Kasongo' }, { text: ' and ' }, { text: '@Grady Ilunga', who: 'Grady Ilunga' }, { text: '!' },
    ])
    expect(mentionParts('mail me@Grady Ilunga or @Nobody or @Grady Ilungas', names)).toEqual([{ text: 'mail me@Grady Ilunga or @Nobody or @Grady Ilungas' }])
  })
  it('finds the name being typed and suggests people', () => {
    expect(mentionQuery('Hello @cl')).toBe('cl')
    expect(mentionQuery('@')).toBe('')
    expect(mentionQuery('a@cl')).toBeUndefined()
    expect(mentionQuery('@Grady Ilunga is here')).toBeUndefined()
    expect(mentionMatches('il', names)).toEqual(['Grady Ilunga'])
    expect(mentionMatches('', names).length).toBe(3)
  })
})
