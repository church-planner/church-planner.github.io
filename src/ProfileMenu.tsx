import { useEffect, useRef, useState } from 'react'
import { t } from './i18n'
import { ChoirMark, Icon } from './icons'
import { LangSwitch, today } from './ui'
import { useDB } from './store'

/** Top-right account button: who is signed in, Settings, About and Sign out. */
export function ProfileMenu({ name, email, role, admin, church, onSignOut }: {
  name: string; email: string; role: string; admin: boolean; church: string; onSignOut: () => void
}) {
  const [open, setOpen] = useState(false)
  const [about, setAbout] = useState(false)
  const db = useDB()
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
  const photo = db.people.find((p) => p.email.trim().toLowerCase() === email.trim().toLowerCase())?.photo
  const face = photo && photo.startsWith('data:image/') ? <img src={photo} alt="" /> : null
  const initials = (name || email).split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?'

  return (
    <div className="profile" ref={root}>
      <button className="profile-btn" aria-haspopup="menu" aria-expanded={open} aria-label={t('Your account')} onClick={() => setOpen(!open)}>
        {face ?? initials}
      </button>
      {open && (
        <div className="profile-menu" role="menu">
          <div className="profile-who">
            <span className="profile-face" aria-hidden="true">{face ?? initials}</span>
            <div>
              <strong>{name || email}</strong>
              {name && <span>{email}</span>}
              <em className={admin ? 'role admin' : 'role'}>{role}</em>
            </div>
          </div>
          <a role="menuitem" href="#/services" onClick={() => setOpen(false)}><Icon name="calendar" />{t('My schedule')}</a>
          <a role="menuitem" href="#/settings" onClick={() => setOpen(false)}><Icon name="settings" />{admin ? t('Settings') : t('Account')}</a>
          <button role="menuitem" onClick={() => { setOpen(false); setAbout(true) }}><Icon name="home" />{t('About')}</button>
          <div className="profile-lang"><span>{t('Language')}</span><LangSwitch /></div>
          <button role="menuitem" className="sign-out" onClick={() => { setOpen(false); onSignOut() }}>{t('Sign out')}</button>
        </div>
      )}
      {about && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setAbout(false)}>
          <div className="modal about" role="dialog" aria-label={t('About')}>
            <div className="about-top">
              <button className="about-close" onClick={() => setAbout(false)} aria-label={t('Close')}>✕</button>
              <ChoirMark />
              <span className="eyebrow">{t('About')}</span>
              <h2>{church}</h2>
              <p>{t('The choir planner: services, songs, schedules and chat in one place.')}</p>
            </div>
            <div className="about-stats">
              <span><strong>{db.people.length}</strong><small>{t('People')}</small></span>
              <span><strong>{db.songs.length}</strong><small>{t('Songs')}</small></span>
              <span><strong>{db.plans.filter((p) => p.date >= today()).length}</strong><small>{t('Services ahead')}</small></span>
            </div>
            <ul className="about-list">
              <li><span className="notice-icon"><Icon name="chat" /></span><div><strong>{t('Chat')}</strong><small>{t('Stays inside the app.')}</small></div></li>
              <li><span className="notice-icon"><Icon name="bell" /></span><div><strong>{t('Announcements')}</strong><small>{t('Shown on Home and sent to everyone by email.')}</small></div></li>
              <li><span className="notice-icon"><Icon name="calendar" /></span><div><strong>{t('Reminders')}</strong><small>{t('One email each Monday with your week.')}</small></div></li>
              <li><span className="notice-icon"><Icon name="home" /></span><div><strong>{t('On your phone')}</strong><small>{t('Open the browser menu and choose Add to Home Screen.')}</small></div></li>
            </ul>
            <p className="about-help">{t('Questions or a problem? Ask your choir administrator.')}</p>
          </div>
        </div>
      )}
    </div>
  )
}
