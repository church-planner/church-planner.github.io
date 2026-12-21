import { useEffect, useRef, useState } from 'react'
import { t } from './i18n'
import { ChoirMark } from './icons'

/** Top-right account button: who is signed in, Settings, About and Sign out. */
export function ProfileMenu({ name, email, role, admin, church, onSignOut }: {
  name: string; email: string; role: string; admin: boolean; church: string; onSignOut: () => void
}) {
  const [open, setOpen] = useState(false)
  const [about, setAbout] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc) }
  }, [open])
  useEffect(() => {
    if (!about) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbout(false) }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [about])
  const initials = (name || email).split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?'

  return (
    <div className="profile" ref={root}>
      <button className="profile-btn" aria-haspopup="menu" aria-expanded={open} aria-label={t('Your account')} onClick={() => setOpen(!open)}>
        {initials}
      </button>
      {open && (
        <div className="profile-menu" role="menu">
          <div className="profile-who">
            <strong>{name || email}</strong>
            <span>{name ? email + ' · ' : ''}{role}</span>
          </div>
          <a role="menuitem" href="#/settings" onClick={() => setOpen(false)}>{admin ? t('Settings') : t('Account')}</a>
          <button role="menuitem" onClick={() => { setOpen(false); setAbout(true) }}>{t('About')}</button>
          <button role="menuitem" onClick={() => { setOpen(false); onSignOut() }}>{t('Sign out')}</button>
        </div>
      )}
      {about && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setAbout(false)}>
          <div className="modal about" role="dialog" aria-label={t('About')}>
            <div className="modal-head">
              <h2>{t('About')}</h2>
              <button className="ghost" onClick={() => setAbout(false)} aria-label={t('Close')}>✕</button>
            </div>
            <div className="about-brand"><ChoirMark /><strong>{church}</strong></div>
            <p>{t('The choir planner for {church}: services, songs, schedules, attendance and chat in one place.', { church })}</p>
            <dl className="kv">
              <dt>{t('Chat')}</dt><dd>{t('Stays inside the app.')}</dd>
              <dt>{t('Announcements')}</dt><dd>{t('Shown on Home and sent to everyone by email.')}</dd>
              <dt>{t('Reminders')}</dt><dd>{t('Emailed 24 hours before you serve.')}</dd>
            </dl>
            <p className="muted small">{t('Questions or a problem? Ask your choir administrator.')}</p>
          </div>
        </div>
      )}
    </div>
  )
}
