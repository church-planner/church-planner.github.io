import { createPortal } from 'react-dom'
import { embedFor } from './logic/embed'
import { play, usePlaying } from './Player'
import { lang, locale, setLang, t } from './i18n'
import { songTarget } from './logic/song'
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { useIsAdmin } from './auth'
import { Icon } from './icons'
import type { Person } from './types'

export const fullName = (p?: Person) => (p ? `${p.firstName} ${p.lastName}`.trim() : t('Unknown'))

export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const today = () => ymd(new Date())

export const fmtDate = (
  s: string,
  opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
) => (s ? new Date(s + 'T00:00').toLocaleDateString(locale(), opts) : '')

export const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency }).format(n)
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
  // Drawn on the body, not inside the page: wherever the page is scrolled to, the window opens in view.
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="ghost" onClick={onClose} aria-label={t('Close')}>
            ✕
          </button>
        </div>
        {/* Standard members can open a record to read it, but every control inside is disabled. */}
        <fieldset className="plain" disabled={!admin}>
          {children}
        </fieldset>
      </div>
    </div>,
    document.body,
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
        <h1 data-ghost={title}>{title}</h1>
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

/**
 * The 6-digit code box for two-step verification: large digits, numbers only, and it sends the
 * code by itself once the sixth digit is in. `attempt` changes after a wrong code to empty the box.
 */
export function CodeInput({ onComplete, disabled, attempt = 0 }: { onComplete: (code: string) => void; disabled?: boolean; attempt?: number }) {
  const [value, setValue] = useState('')
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setValue('')
    box.current?.focus()
  }, [attempt])
  return (
    <input
      ref={box}
      className="code-input"
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      aria-label={t('6-digit code')}
      placeholder="000000"
      maxLength={7}
      required
      autoFocus
      disabled={disabled}
      value={value}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
        setValue(digits)
        if (digits.length === 6) onComplete(digits)
      }}
    />
  )
}

/** Shrinks a chosen picture to a small centred square JPEG, so a profile photo stays a few kilobytes. */
export async function squarePhoto(file: File, size = 240): Promise<string> {
  const img = await createImageBitmap(file)
  const side = Math.min(img.width, img.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size)
  return canvas.toDataURL('image/jpeg', 0.82)
}

/** Initials on a soft tint; the tint is derived from the name so it stays stable. */
export function Avatar({ name, photo }: { name: string; photo?: string }) {
  if (photo && photo.startsWith('data:image/'))
    return (
      <span className="avatar photo" aria-hidden="true">
        <img src={photo} alt="" />
      </span>
    )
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

/** A link that opens Google Calendar's own "new event" screen with everything filled in. Nothing is saved to the device. */
export function googleCalendarUrl(ev: { title: string; date: string; time: string; end?: string; description: string }) {
  const day = (d: Date) => ymd(d).replace(/-/g, '')
  const local = (d: Date) => `${day(d)}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`
  let dates: string
  if (ev.time) {
    const start = new Date(`${ev.date}T${ev.time}`)
    const end = ev.end && ev.end > ev.time ? new Date(`${ev.date}T${ev.end}`) : new Date(start.getTime() + 90 * 60000)
    dates = `${local(start)}/${local(end)}`
  } else {
    const start = new Date(`${ev.date}T12:00`)
    dates = `${day(start)}/${day(new Date(start.getTime() + 86400000))}`
  }
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(ev.title)}&dates=${dates}&details=${encodeURIComponent(ev.description)}`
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
  if (lang === 'fr') return `${h} h ${String(m).padStart(2, '0')}`
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** "9:00 AM – 11:00 AM · Call time 8:25 AM", or "Time to be confirmed" when the start is not set. */
export function planTimes(p: { time: string; endTime?: string; callTime?: string }) {
  const range = p.time ? fmtTime(p.time) + (p.endTime ? ` – ${fmtTime(p.endTime)}` : '') : t('Time to be confirmed')
  return p.callTime ? `${range} · ${t('Meeting time {time}', { time: fmtTime(p.callTime) })}` : range
}

/**
 * A "listen" link for a song. Only real web addresses are ever turned into links (so a stored
 * value can never run script), and on iPhone the matching app is opened directly when there is one.
 */
export function SongLink({ url }: { url?: string }) {
  const playing = usePlaying()
  const target = songTarget(url)
  if (!target) return null
  const { label, app } = target
  const u = { href: target.href }

  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const embed = embedFor(target.href)
  return (
    <span className="listen-group">
    {embed && (
      <button type="button" className={`listen ${embed.kind}`} title={t('Play here')}
        onClick={(e) => { e.stopPropagation(); playing?.src === embed.src ? undefined : play(embed) }}>
        ▶ {t('Play')}
      </button>
    )}
    <a
      className={embed ? 'listen out' : `listen ${label.split(' ')[0].toLowerCase()}`}
      aria-label={t('Open in {name}', { name: t(label) })}
      href={u.href}
      target="_blank"
      rel="noopener noreferrer"
      title={t('Open in {name}', { name: t(label) })}
      onClick={(e) => {
        e.stopPropagation()
        // Android and computers hand these web links to the installed app by themselves.
        if (!isIOS || !app) return
        e.preventDefault()
        location.href = app
        // If the app is not installed nothing happens, so fall back to the web page.
        setTimeout(() => {
          if (document.visibilityState === 'visible') location.href = u.href
        }, 1500)
      }}
    >
      {embed ? '↗' : <>▶ {t(label)}</>}
    </a>
    </span>
  )
}

export const VOICES = ['Soprano', 'Alto', 'Tenor', 'Bass']
/** "Tenor · Guitar", or whichever of the two a person has. */
export const partOf = (p?: { voice?: string; instrument?: string }) => [p?.voice && t(p.voice), p?.instrument].filter(Boolean).join(' · ')

/** English / Français. The choice is remembered on this device. */
export function LangSwitch() {
  return (
    <span className="seg small lang-switch" role="group" aria-label="Language / Langue">
      {(['en', 'fr'] as const).map((l) => (
        <button key={l} type="button" className={lang === l ? 'on' : ''} aria-pressed={lang === l} onClick={() => lang !== l && setLang(l)}>
          {l === 'en' ? 'English' : 'Français'}
        </button>
      ))}
    </span>
  )
}
