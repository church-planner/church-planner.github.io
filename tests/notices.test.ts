import { describe, expect, it } from 'vitest'
import { notices } from '../src/logic/notices'
import type { Plan } from '../src/types'

const plan = (id: string, date: string, status: string, person = 'me'): Plan => ({
  id, title: 'Service ' + id, date, time: '09:00', endTime: '', callTime: '08:25', series: '', items: [],
  assignments: [{ id: 'a' + id, personId: person, teamId: 't', position: 'Drums', status }],
} as unknown as Plan)
const msg = (id: string, at: string, uid: string) => ({ id, at, uid, by: 'Dan', text: 'Hello\nall' })

describe('bell notices', () => {
  const base = { personId: 'me', userId: 'u-me', seen: '2026-12-20T00:00:00Z', today: '2026-12-21' }

  it('counts requests and unread chat, most pressing first', () => {
    const r = notices({
      plans: [plan('2', '2026-12-27', 'pending'), plan('1', '2026-12-23', 'confirmed'), plan('0', '2026-12-01', 'pending')],
      announcements: [{ id: 'n1', title: 'Rehearsal moved', body: '', date: '2026-12-19', pinned: false }, { id: 'n0', title: 'Old', body: '', date: '2026-11-01', pinned: false }],
      messages: [msg('m1', '2026-12-21T08:00:00Z', 'u-dan'), msg('m2', '2026-12-21T09:00:00Z', 'u-me'), msg('m0', '2026-12-19T09:00:00Z', 'u-dan')],
    }, base)
    expect(r.list.map((n) => n.kind)).toEqual(['request', 'soon', 'chat', 'news'])
    expect(r.count).toBe(2)
    const chat = r.list.find((n) => n.kind === 'chat')
    expect(chat && chat.kind === 'chat' && chat.text).toBe('Hello all')
  })

  it('is empty when nothing waits, and ignores other people and far-off services', () => {
    const r = notices({ plans: [plan('1', '2026-12-30', 'confirmed'), plan('2', '2026-12-22', 'pending', 'someone')], announcements: [], messages: [] }, base)
    expect(r).toEqual({ list: [], count: 0 })
  })

  it('does not count chat while the chat is open', () => {
    const r = notices({ plans: [], announcements: [], messages: [msg('m1', '2026-12-21T08:00:00Z', 'u-dan')] }, { ...base, inChat: true })
    expect(r.count).toBe(0)
  })
})

describe('mentions in the bell', () => {
  it('puts a message that names the person with @ ahead of other chat', () => {
    const m = (id: string, at: string, text: string) => ({ id, at, uid: 'u-dan', by: 'Dan', text })
    const r = notices({ plans: [], announcements: [], messages: [m('a', '2026-12-21T08:00:00Z', 'Can @grace mwala lead?'), m('b', '2026-12-21T09:00:00Z', 'Thanks @Grace Mwalala')] },
      { userId: 'u-me', seen: '2026-12-20T00:00:00Z', today: '2026-12-21', name: 'Grace Mwala' })
    expect(r.list.map((n) => n.kind)).toEqual(['mention', 'chat'])
    expect(r.list[0]).toMatchObject({ count: 1, by: 'Dan', text: 'Can @grace mwala lead?' })
    expect(r.count).toBe(2)
  })
})
