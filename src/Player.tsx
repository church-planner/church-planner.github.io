import { useSyncExternalStore } from 'react'
import { t } from './i18n'
import type { Embed } from './logic/embed'

// One small player for the whole app; it keeps playing while you move between pages.
let current: Embed | null = null
const listeners = new Set<() => void>()
const set = (next: Embed | null) => { current = next; listeners.forEach((l) => l()) }
export const play = (embed: Embed) => set(embed)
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
      <iframe key={now.src} src={now.kind === 'youtube' ? `${now.src}&origin=${encodeURIComponent(location.origin)}` : now.src} title={t('Player')} referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
    </aside>
  )
}
