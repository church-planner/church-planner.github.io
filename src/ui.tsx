import { useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { useIsAdmin } from './auth'
import { Icon } from './icons'
import type { Person } from './types'

export const fullName = (p?: Person) => (p ? `${p.firstName} ${p.lastName}`.trim() : 'Unknown')

export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const today = () => ymd(new Date())

export const fmtDate = (
  s: string,
  opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
) => (s ? new Date(s + 'T00:00').toLocaleDateString(undefined, opts) : '')

export const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n)
  } catch {
    return n.toFixed(2)
  }
}

/** Prevents the page reload and returns the form's values keyed by input name. */
export const formData = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
}

export const byName = (a: Person, b: Person) =>
  (a.lastName + a.firstName).localeCompare(b.lastName + b.firstName)

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const admin = useIsAdmin()
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {/* Standard members can open a record to read it, but every control inside is disabled. */}
        <fieldset className="plain" disabled={!admin}>
          {children}
        </fieldset>
      </div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function Header({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      <div className="row">{children}</div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name="inbox" size={22} />
      </span>
      <div>{children}</div>
    </div>
  )
}

export function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/** Initials on a soft tint; the tint is derived from the name so it stays stable. */
export function Avatar({ name }: { name: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || '?'
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 997
  return (
    <span className={`avatar t${hash % 6}`} aria-hidden="true">
      {initials}
    </span>
  )
}

// Brief messages at the bottom of the screen, used instead of browser alert boxes.
let toasts: { id: number; text: string }[] = []
let toastId = 0
const toastListeners = new Set<() => void>()
const emitToasts = () => toastListeners.forEach((l) => l())

export function toast(text: string) {
  const id = ++toastId
  toasts = [...toasts, { id, text }]
  emitToasts()
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id)
    emitToasts()
  }, 4500)
}

export function Toasts() {
  const list = useSyncExternalStore(
    (cb) => {
      toastListeners.add(cb)
      return () => toastListeners.delete(cb)
    },
    () => toasts,
  )
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  )
}

/** Saves a one-event calendar file; phones and desktop calendars offer to add it when opened. */
export function downloadIcs(ev: { uid: string; title: string; date: string; time: string; end?: string; description: string }) {
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n')
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const local = (d: Date) =>
    `${ymd(d).replace(/-/g, '')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`
  let when: string[]
  if (ev.time) {
    const start = new Date(`${ev.date}T${ev.time}`)
    const end = ev.end && ev.end > ev.time ? new Date(`${ev.date}T${ev.end}`) : new Date(start.getTime() + 90 * 60000)
    when = [`DTSTART:${local(start)}`, `DTEND:${local(end)}`]
  } else when = [`DTSTART;VALUE=DATE:${ev.date.replace(/-/g, '')}`]
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Church Planner//EN',
    'BEGIN:VEVENT',
    `UID:${ev.uid}@church-planner`,
    `DTSTAMP:${stamp}`,
    ...when,
    `SUMMARY:${esc(ev.title)}`,
    `DESCRIPTION:${esc(ev.description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  downloadFile(`${ev.title.replace(/[^\w -]/g, '').trim() || 'event'}.ics`, lines.join('\r\n'), 'text/calendar')
}

/** "19:00" -> "7:00 PM". */
export function fmtTime(t?: string) {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** "9:00 AM – 11:00 AM · Call time 8:25 AM", or "Time to be confirmed" when the start is not set. */
export function planTimes(p: { time: string; endTime?: string; callTime?: string }) {
  const range = p.time ? fmtTime(p.time) + (p.endTime ? ` – ${fmtTime(p.endTime)}` : '') : 'Time to be confirmed'
  return p.callTime ? `${range} · Call time ${fmtTime(p.callTime)}` : range
}
