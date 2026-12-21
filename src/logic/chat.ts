import type { Message } from '../types'

export type Thread = { root: Message; replies: Message[] }

const byTime = (a: Message, b: Message) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)

/** First messages oldest to newest, each with its replies. A reply whose first message is gone is dropped. */
export function threads(messages: Message[]): Thread[] {
  const roots = messages.filter((m) => !m.replyTo).sort(byTime)
  return roots.map((root) => ({ root, replies: messages.filter((m) => m.replyTo === root.id).sort(byTime) }))
}

export type Part = { text: string; url?: string }

/** Splits a message so web links can be made clickable. Only http(s) links count. */
export function linkify(text: string): Part[] {
  const parts: Part[] = []
  let last = 0
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    let raw = match[0].replace(/[.,;:!?)\]]+$/, '')
    let url = ''
    try {
      const parsed = new URL(raw)
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) url = parsed.href
    } catch { /* not a link */ }
    if (!url) continue
    if (match.index > last) parts.push({ text: text.slice(last, match.index) })
    parts.push({ text: raw, url })
    last = match.index + raw.length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

/** Newest message time from someone else, to show an unread dot. */
export const latestFromOthers = (messages: Message[], uid: string) =>
  messages.reduce((max, m) => (m.uid !== uid && m.at > max ? m.at : max), '')

/** A link as shown in a message: the site and the start of the path, never the long tracking tail. */
export function shortLink(url: string): string {
  try {
    const u = new URL(url)
    const path = u.pathname === '/' ? '' : u.pathname
    const text = u.hostname.replace(/^www\./, '') + path
    return text.length > 34 ? text.slice(0, 33) + '…' : text
  } catch {
    return url
  }
}

/** Local calendar day of a message, as YYYY-MM-DD. */
export const dayOf = (at: string) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
