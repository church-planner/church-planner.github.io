import { useSyncExternalStore } from 'react'
import { t } from './i18n'
import type { Embed } from './logic/embed'

// iPhones refuse sound that starts by itself inside an embedded player and can leave it black,
// so there the video waits for a tap on its own play button.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// One small player for the whole app; it keeps playing while you move between pages.
let current: Embed | null = null
const listeners = new Set<() => void>()
const set = (next: Embed | null) => { current = next; listeners.forEach((l) => l()) }
export const play = (embed: Embed) => set(embed)
export const stop = () => set(null)
/** The address to load in a player frame. */
export const frameSrc = (e: Embed) => (e.kind === 'youtube' ? `${IOS ? e.src.replace('autoplay=1&', '') : e.src}&origin=${encodeURIComponent(location.origin)}` : e.src)
export const usePlaying = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => current)

export function Player() {
  const now = usePlaying()
  if (!now) return null
  return (
    <aside className={`player ${now.kind} no-print`} aria-label={t('Player')}>
      <div className="player-head">
        <span>{t('Now playing')}</span>
        <a href={now.href} target="_blank" rel="noopener noreferrer">{now.kind === 'spotify' ? t('Full song in Spotify') : t('Open in YouTube')} ↗</a>
        <button className="ghost sm" onClick={() => set(null)} aria-label={t('Close player')}>✕</button>
      </div>
      <iframe key={now.src} src={frameSrc(now)} title={t('Player')} referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
    </aside>
  )
}
