import { useEffect, useRef, useState } from 'react'
import { t } from './i18n'
import { ChoirMark, Icon } from './icons'
import { LangSwitch, squarePhoto, toast, today } from './ui'
import { syncNow, useDB } from './store'
import { supabase } from './cloud'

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
  const mine = db.people.find((p) => p.email.trim().toLowerCase() === email.trim().toLowerCase())
  const photo = mine?.photo
  const picker = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  // The database only lets each person change the picture on their own entry.
  const setMyPhoto = async (next: string) => {
    setSaving(true)
    const { error } = await supabase.rpc('set_my_photo', { photo: next })
    if (!error) await syncNow()
    setSaving(false)
    toast(error ? error.message : next ? t('Photo saved.') : t('Photo removed.'))
  }
  const choose = async (file?: File) => {
    if (!file) return
    try {
      await setMyPhoto(await squarePhoto(file))
    } catch {
      toast(t('That picture could not be read. Try another one.'))
    }
  }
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
            {mine
              ? <button type="button" className="profile-face pick" disabled={saving} aria-label={photo ? t('Change photo') : t('Add a photo')} onClick={() => picker.current?.click()}>{face ?? initials}<i aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg></i></button>
              : <span className="profile-face" aria-hidden="true">{face ?? initials}</span>}
            <div>
              <strong>{name || email}</strong>
              {name && <span>{email}</span>}
              <em className={admin ? 'role admin' : 'role'}>{role}</em>
            </div>
          </div>
          {mine && <button role="menuitem" disabled={saving} onClick={() => picker.current?.click()}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>{saving ? t('Saving…') : photo ? t('Change photo') : t('Add a photo')}</button>}
          {mine && photo && <button role="menuitem" disabled={saving} onClick={() => void setMyPhoto('')}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>{t('Remove photo')}</button>}
          <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void choose(file) }} />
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
