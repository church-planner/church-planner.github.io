import type { Message } from '../types'

export type Thread = { root: Message; replies: Message[] }

const byTime = (a: Message, b: Message) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)

/** First messages oldest to newest, each with its replies. A reply whose first message is gone is dropped. */
export function threads(messages: Message[]): Thread[] {
  const roots = messages.filter((m) => !m.replyTo).sort(byTime)
  return roots.map((root) => ({ root, replies: messages.filter((m) => m.replyTo === root.id).sort(byTime) }))
}

/** One color per conversation (a first message that has replies), in turn, so neighbours never match. */
export const TALK_COLORS = ['#2f6fde', '#1f9d6b', '#8b4fd6', '#d6457a', '#0f95a8', '#c98a12']
export function talkColors(list: Thread[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const { root, replies } of list) if (replies.length) out.set(root.id, TALK_COLORS[out.size % TALK_COLORS.length])
  return out
}

export type Read = { user_id: string; person_id: string; seen_at: string }

/** People (by their entry in People) who opened the chat after this message was sent, its author left out. */
export function seenBy(message: Pick<Message, 'at' | 'uid'>, reads: Read[]): string[] {
  const at = Date.parse(message.at)
  return [...new Set(reads.filter((r) => r.user_id !== message.uid && Date.parse(r.seen_at) >= at).map((r) => r.person_id))]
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

export type Piece = { text: string; who?: string }

const wordChar = /[\p{L}\p{N}]/u

/** Splits plain text so each "@Name" of a known person can be highlighted. Longer names win. */
export function mentionParts(text: string, names: string[]): Piece[] {
  const known = [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)
  const low = text.toLowerCase()
  const pieces: Piece[] = []
  let last = 0
  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    if (at < last || (at > 0 && wordChar.test(text[at - 1]))) continue
    const who = known.find((n) => low.startsWith(n.toLowerCase(), at + 1) && !wordChar.test(text[at + 1 + n.length] ?? ''))
    if (!who) continue
    if (at > last) pieces.push({ text: text.slice(last, at) })
    pieces.push({ text: text.slice(at, at + 1 + who.length), who })
    last = at + 1 + who.length
  }
  if (last < text.length) pieces.push({ text: text.slice(last) })
  return pieces
}

/** The name being typed after an "@" just before the cursor, if any. */
export function mentionQuery(before: string) {
  return /(?:^|[\s(])@([\p{L}\p{N}'’-]*(?: [\p{L}\p{N}'’-]*)?)$/u.exec(before)?.[1]
}

/** People whose first or last name starts with what was typed, best matches first. */
export function mentionMatches(query: string, names: string[]) {
  const q = query.trim().toLowerCase()
  const starts = names.filter((n) => n.toLowerCase().startsWith(q))
  const inside = names.filter((n) => !starts.includes(n) && n.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)))
  return [...starts, ...inside].slice(0, 6)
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
