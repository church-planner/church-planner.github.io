import { useState, type RefObject } from 'react'
import { t } from '../i18n'
import { embedFor, youtubeThumb } from '../logic/embed'
import { lyricsSearch, songTarget, spotifyCover } from '../logic/song'
import { frameSrc, stop } from '../Player'
import { useDB } from '../store'
import type { Plan, PlanItem } from '../types'
import { fmtDate } from '../ui'

/**
 * Practice: one song of a service at a time, with everything needed to rehearse it in one place.
 * The recording plays inside this window, because a window like this covers the app's small player.
 */
export default function Practice({ dialog, plan, items, index, setIndex }: {
  dialog: RefObject<HTMLDialogElement | null>
  plan?: Plan
  items: PlanItem[]
  index: number
  setIndex: (i: number) => void
}) {
  const db = useDB()
  const [playing, setPlaying] = useState(false)
  const current = Math.min(index, Math.max(0, items.length - 1))
  const item = items[current]
  const track = item && db.songs.find((s) => s.id === item.songId)
  const next = items[current + 1]
  const embed = embedFor(track?.link)
  const target = songTarget(track?.link)
  const art = spotifyCover(track?.cover) ?? youtubeThumb(track?.link)
  const lead = db.people.find((p) => p.id === item?.leadId)?.firstName.trim() || track?.lead || ''
  const facts = [[t('Key'), track?.key], [t('BPM'), track?.bpm], [t('Time'), track?.timeSignature]].filter((f): f is [string, string] => !!f[1])
  const go = (i: number) => i >= 0 && i < items.length && setIndex(i)

  return (
    <dialog
      className="practice"
      ref={dialog}
      aria-label={t('Practice')}
      onClose={() => setPlaying(false)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(current + 1)
        if (e.key === 'ArrowLeft') go(current - 1)
      }}
    >
      <header className="practice-top">
        <div>
          <small>{t('Practice')}</small>
          {plan && <strong>{plan.title} · {fmtDate(plan.date, { weekday: 'short', month: 'short', day: 'numeric' })}</strong>}
        </div>
        <button className="practice-close" onClick={() => dialog.current?.close()} aria-label={t('Close')}>✕</button>
      </header>

      {items.length > 1 && (
        <div className="practice-steps">
          {items.map((x, i) => (
            <button key={x.id} className={i < current ? 'done' : undefined} aria-current={i === current ? 'step' : undefined} aria-label={`${i + 1}. ${x.title}`} title={x.title} onClick={() => go(i)} />
          ))}
        </div>
      )}

      <section key={item?.id} className="practice-body" aria-live="polite">
        <div className="practice-song">
          {art ? <img src={art} alt="" referrerPolicy="no-referrer" /> : <span className="practice-art" aria-hidden="true">♪</span>}
          <div>
            <small>{t('Song {n} of {total}', { n: current + 1, total: items.length })}</small>
            <h2>{item?.title || t('Songs')}</h2>
            {(track?.artist || track?.author) && <p>{track.artist || track.author}</p>}
          </div>
        </div>

        {(facts.length > 0 || lead) && (
          <div className="practice-facts">
            {facts.map(([label, value]) => <span key={label}><small>{label}</small><b>{value}</b></span>)}
            {lead && <span className="lead"><small>{t('Led by')}</small><b>{lead}</b></span>}
          </div>
        )}

        {embed && (playing ? (
          <iframe key={embed.src} className={`practice-frame ${embed.kind}`} src={frameSrc(embed)} title={t('Player')} referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
        ) : (
          <button className="practice-play" onClick={() => { stop(); setPlaying(true) }}>▶ {t('Play here')}</button>
        ))}

        {track && (target || !track.lyrics) && (
          <div className="practice-links">
            {target && <a href={target.href} target="_blank" rel="noopener noreferrer">{t('Open in {name}', { name: t(target.label) })} ↗</a>}
            {!track.lyrics && <a href={lyricsSearch(track)} target="_blank" rel="noopener noreferrer">{t('Find the lyrics online')} ↗</a>}
          </div>
        )}

        {(track?.notes || item?.notes) && (
          <div className="practice-block">
            <small>{t('Rehearsal notes')}</small>
            <p>{[item?.notes, track?.notes].filter(Boolean).join('\n')}</p>
          </div>
        )}
        {track?.lyrics && (
          <div className="practice-block">
            <small>{t('Lyrics')}</small>
            <p className="lyrics">{track.lyrics}</p>
          </div>
        )}
      </section>

      {items.length > 1 && (
        <footer className="practice-nav">
          <button disabled={current === 0} onClick={() => go(current - 1)} aria-label={t('Previous song')}>←</button>
          <button className="next" disabled={!next} onClick={() => go(current + 1)}>
            {next ? <span><small>{t('Up next')}</small>{next.title}</span> : <span>{t('Last song')}</span>}
            <b aria-hidden="true">→</b>
          </button>
        </footer>
      )}
    </dialog>
  )
}
