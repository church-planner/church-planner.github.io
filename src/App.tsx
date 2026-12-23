import { SOCIALS, socialUrl, type Social } from './logic/socials'
import { Suspense, lazy, useEffect, useState } from 'react'
import { signOut, useAuth } from './auth'
import { t, locale } from './i18n'
import { Login, Message, MfaChallenge, NewPassword, Pending } from './AuthScreens'
import Auditions, { AuditionForm, useNewAuditions } from './pages/Audition'
import { ChoirMark, Icon, type IconName } from './icons'
import { useSheetDraft, unsavedCount, unsavedPrivateCount, update, useDB, useSyncStatus, type SyncStatus } from './store'
import { LangSwitch, Toasts, fmtTime, toast, today } from './ui'
import { ProfileMenu } from './ProfileMenu'
import { Bell } from './Bell'
import { LiveIn, SearchButton } from './TopExtras'
import { notices } from './logic/notices'
import { Player } from './Player'
import { refreshPush } from './push'
import { useMe } from './pages/Mine'
import Dashboard from './pages/Dashboard'

// Home loads with the app; every other page is fetched the first time it is opened.
const People = lazy(() => import('./pages/People'))
const Services = lazy(() => import('./pages/Services'))
const PlanDetail = lazy(() => import('./pages/PlanDetail'))
const Songs = lazy(() => import('./pages/Songs'))
const Groups = lazy(() => import('./pages/Groups'))
const GroupDetail = lazy(() => import('./pages/GroupDetail'))
const Calendar = lazy(() => import('./pages/Calendar'))
const CheckIns = lazy(() => import('./pages/CheckIns'))
const Finance = lazy(() => import('./pages/Finance'))
const Settings = lazy(() => import('./pages/Settings'))
const Chat = lazy(() => import('./pages/Chat'))

const NAV = [
  ['', 'Home'],
  ['chat', 'Chat'],
  ['people', 'People'],
  ['services', 'Services'],
  ['songs', 'Songs'],
  ['groups', 'Groups'],
  ['calendar', 'Calendar'],
  ['checkins', 'Attendance'],
  ['finance', 'Contributions'],
] as const

// Simple one-path glyphs for each platform.
const SOCIAL_ICON: Record<Social, string> = {
  facebook: 'M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.400-3.9 4v2.200H8v3h2.500V21z',
  instagram: 'M12 7.300a4.700 4.700 0 1 0 0 9.400 4.700 4.700 0 0 0 0-9.400zm0 7.700a3 3 0 1 1 0-6 3 3 0 0 1 0 6zm6-7.900a1.100 1.100 0 1 1-2.200 0 1.100 1.100 0 0 1 2.200 0zM16.500 3h-9A4.500 4.500 0 0 0 3 7.500v9A4.500 4.500 0 0 0 7.500 21h9a4.500 4.500 0 0 0 4.500-4.500v-9A4.500 4.500 0 0 0 16.500 3zm2.800 13.500a2.800 2.800 0 0 1-2.800 2.800h-9a2.800 2.800 0 0 1-2.800-2.800v-9a2.800 2.800 0 0 1 2.800-2.800h9a2.800 2.800 0 0 1 2.800 2.800z',
  youtube: 'M21.600 7.200a2.500 2.500 0 0 0-1.800-1.800C18.200 5 12 5 12 5s-6.200 0-7.800.4A2.500 2.500 0 0 0 2.400 7.200C2 8.800 2 12 2 12s0 3.200.4 4.800a2.500 2.500 0 0 0 1.800 1.800C5.800 19 12 19 12 19s6.200 0 7.800-.4a2.500 2.500 0 0 0 1.800-1.800c.4-1.600.4-4.800.4-4.800s0-3.200-.4-4.800zM10 15V9l5.200 3z',
  tiktok: 'M16.500 3h-3v12.200a2.600 2.600 0 1 1-2.600-2.600c.3 0 .5 0 .8.100V9.600a5.600 5.600 0 1 0 4.800 5.600V9.300a7 7 0 0 0 4 1.300v-3a4 4 0 0 1-4-4.600z',
}

const SYNC_LABEL: Record<SyncStatus, string> = {
  local: '',
  loading: 'Loading…',
  saving: 'Saving…',
  saved: 'All changes saved',
  offline: 'Offline — changes saved on this device',
}

// Hash routing (#/people) works on any static host without server rewrites.
function useRoute() {
  // The bundled request email links to #/services/mine: open Services on My schedule.
  const read = () => {
    if (/^#\/?services\/mine\/?$/.test(location.hash)) {
      sessionStorage.setItem('svc-view', 'mine')
      history.replaceState(null, '', '#/services')
    }
    return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  }
  const [parts, setParts] = useState(read)
  useEffect(() => {
    const onChange = () => setParts(read())
    addEventListener('hashchange', onChange)
    return () => removeEventListener('hashchange', onChange)
  }, [])
  return parts
}

export function confirmSignOut() {
  const n = unsavedCount()
  if (
    n &&
    !confirm(
      n === 1
        ? t('1 change has not reached the server yet and will be lost if you sign out now. Sign out anyway?')
        : t('{n} changes have not reached the server yet and will be lost if you sign out now. Sign out anyway?', { n }),
    )
  )
    return
  void signOut()
}

export default function App() {
  const auth = useAuth()
  const db = useDB()
  const sync = useSyncStatus()
  const draft = useSheetDraft()
  const me = useMe()
  const [section = '', id, sub] = useRoute()
  const [menuOpen, setMenuOpen] = useState(false)
  const tabs = auth.status === 'member' && auth.role === 'admin' ? ['', 'services', 'chat', 'songs'] : ['', 'chat', 'services', 'songs']
  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 860px)')
    const reset = () => setMenuOpen(false)
    breakpoint.addEventListener('change', reset)
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('keydown', close); breakpoint.removeEventListener('change', reset) }
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [section, id, sub])
  // On a phone, a sideways swipe on a main page moves to the next or previous page in the menu's order.
  useEffect(() => {
    if (auth.status !== 'member' || id) return
    let start: { x: number; y: number; at: number } | null = null
    const skip = (el: Element | null) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.matches('input, textarea, select, [contenteditable], [draggable="true"], iframe, .overlay, .modal, .no-swipe')) return true
        if (n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true
      }
      return false
    }
    const down = (e: TouchEvent) => {
      const p = e.touches[0]
      start = null
      if (e.touches.length !== 1 || !window.matchMedia('(max-width: 860px)').matches) return
      if (p.clientX < 28 || p.clientX > innerWidth - 28) return // leave the phone's own edge gestures alone
      if (menuOpen || document.querySelector('.overlay') || skip(e.target as Element)) return
      start = { x: p.clientX, y: p.clientY, at: Date.now() }
    }
    const up = (e: TouchEvent) => {
      if (!start) return
      const p = e.changedTouches[0]
      const dx = p.clientX - start.x
      const dy = p.clientY - start.y
      const quick = Date.now() - start.at < 700
      start = null
      if (!quick || Math.abs(dx) < 80 || Math.abs(dy) > Math.abs(dx) * 0.45 || String(getSelection() ?? '')) return
      const at = NAV.findIndex(([path]) => path === section)
      const next = NAV[at + (dx < 0 ? 1 : -1)]
      if (at < 0 || !next) return
      document.documentElement.dataset.swipe = dx < 0 ? 'next' : 'back'
      setTimeout(() => delete document.documentElement.dataset.swipe, 450)
      location.hash = '#/' + next[0]
    }
    addEventListener('touchstart', down, { passive: true })
    addEventListener('touchend', up, { passive: true })
    return () => { removeEventListener('touchstart', down); removeEventListener('touchend', up) }
  }, [auth.status, section, id, menuOpen])
  // On a phone, a sideways swipe on a main page moves to the next or previous page in the menu's order.
  useEffect(() => {
    if (auth.status !== 'member' || id) return
    let start: { x: number; y: number; at: number } | null = null
    const skip = (el: Element | null) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.matches('input, textarea, select, [contenteditable], [draggable="true"], iframe, .overlay, .modal, .no-swipe')) return true
        if (n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true
      }
      return false
    }
    const down = (e: TouchEvent) => {
      const p = e.touches[0]
      start = null
      if (e.touches.length !== 1 || !window.matchMedia('(max-width: 860px)').matches) return
      if (p.clientX < 28 || p.clientX > innerWidth - 28) return // leave the phone's own edge gestures alone
      if (document.querySelector('.overlay, .site-nav.open') || skip(e.target as Element)) return
      start = { x: p.clientX, y: p.clientY, at: Date.now() }
    }
    const up = (e: TouchEvent) => {
      if (!start) return
      const p = e.changedTouches[0]
      const dx = p.clientX - start.x
      const dy = p.clientY - start.y
      const quick = Date.now() - start.at < 700
      start = null
      if (!quick || Math.abs(dx) < 80 || Math.abs(dy) > Math.abs(dx) * 0.45 || String(getSelection() ?? '')) return
      const at = NAV.findIndex(([path]) => path === section)
      const next = NAV[at + (dx < 0 ? 1 : -1)]
      if (at < 0 || !next) return
      document.documentElement.dataset.swipe = dx < 0 ? 'next' : 'back'
      setTimeout(() => delete document.documentElement.dataset.swipe, 450)
      location.hash = `#/${next[0]}`
    }
    addEventListener('touchstart', down, { passive: true })
    addEventListener('touchend', up, { passive: true })
    return () => { removeEventListener('touchstart', down); removeEventListener('touchend', up) }
  }, [auth.status, section, id])
  // Picking a page closes the phone menu.
  useEffect(() => setMenuOpen(false), [section, id, sub])
  useEffect(() => {
    const onConflict = (e: Event) => {
      const names = (e as CustomEvent<string[]>).detail
      toast(t('Someone else changed {what} at the same time, so your change was not saved. Their version is shown now; please make your change again.', { what: names.slice(0, 3).join(', ') }))
    }
    addEventListener('cp-conflict', onConflict)
    return () => removeEventListener('cp-conflict', onConflict)
  }, [])

  const signedIn = auth.status === 'member' ? auth.userId : ''
  // Admins see waiting audition requests on the bell; looked up again on each page change.
  const newAuditions = useNewAuditions(auth.status === 'member' && auth.role === 'admin', section)
  useEffect(() => { if (signedIn) void refreshPush().catch(() => {}) }, [signedIn])

  // Reminders are timed in the church's time zone; the first admin's own zone is the starting value.
  const needsZone = auth.status === 'member' && auth.role === 'admin' && sync === 'saved' && !db.timezone
  useEffect(() => {
    if (needsZone) update((d) => (d.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone))
  }, [needsZone])

  // The audition form is public: it opens for anyone, signed in or not.
  if (section === 'audition') return <AuditionForm />
  // Local development only: look at the sign-in page without signing out.
  if (import.meta.env.DEV && section === 'preview-sign-in') return <Login />
  if (auth.status === 'loading') return <Message title={t('Loading…')} />
  if (auth.status === 'signedOut') return <Login />
  if (auth.status === 'recovery') return <NewPassword invite={auth.invite} />
  if (auth.status === 'mfa') return <MfaChallenge />
  if (auth.status === 'pending') return <Pending email={auth.email} />
  if (auth.status === 'error') return <Message title={t("Can't connect")} text={auth.message} retry />
  // Hold the app back until the first download finishes, so nobody edits a stale copy.
  if (sync === 'loading' || sync === 'local') return <Message title={t('Loading your church data…')} />

  const admin = auth.role === 'admin'
  let page
  if (section === 'people') page = <People id={id} />
  else if (section === 'services') page = id ? <PlanDetail id={id} edit={admin && sub === 'edit'} /> : <Services />
  else if (section === 'chat') page = <Chat />
  else if (section === 'songs') page = <Songs playlists={id === 'playlists'} id={id} />
  else if (section === 'groups') page = id ? <GroupDetail id={id} /> : <Groups />
  else if (section === 'calendar') page = <Calendar requestedDay={id} />
  else if (section === 'checkins') page = <CheckIns key={id ?? ''} sessionId={id} />
  else if (section === 'finance' || section === 'giving') page = <Finance />
  else if (section === 'auditions' && admin) page = <Auditions />
  else if (section === 'settings') page = <Settings />
  else page = <Dashboard />

  const seen = localStorage.getItem('cp-chat-seen') ?? ''
  const bell = notices(db, { personId: me?.id, userId: auth.userId, seen, today: today(), inChat: section === 'chat' })
  if (newAuditions > 0) {
    bell.list.unshift({ kind: 'audition', key: 'auditions', count: newAuditions })
    bell.count += newAuditions
  }
  const footNext = db.plans.filter((p) => p.date >= today()).sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time))[0]
  const unreadCount = section === 'chat' ? 0 : (db.messages ?? []).filter((m) => m.uid !== auth.userId && m.at > seen).length
  const unread = unreadCount > 0
  const socialLinks = (Object.keys(SOCIALS) as Social[]).map(kind => [kind, socialUrl(kind, db.socials?.[kind])] as const).filter(([, url]) => url)

  return (
    <div className={admin ? 'app' : 'app view-only'}>
      {/* The same drifting worship photos as the sign-in screen, behind every page. */}
      <div className="slides backdrop no-print" aria-hidden="true">
        {[1, 7, 13, 5, 18, 6, 14, 2, 20, 8, 15, 10, 19, 3, 16, 9, 12, 17, 11, 4].map((n, i) => (
          <span key={n} style={{ backgroundImage: `url(./slides/worship-${n}.jpg)`, animationDelay: `${i * 7}s` }} />
        ))}
      </div>
      <nav id="site-menu" className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand">
          <ChoirMark />
          {db.churchName}
        </div>
        <div className="nav-links" onClick={() => setMenuOpen(false)}>
          {NAV.map(([path, label]) => (
            <a key={path} href={`#/${path}`} className={section === path ? 'active' : ''}>
              <Icon name={(path === 'finance' ? 'giving' : path || 'home') as IconName} />
              {t(label)}
              {path === 'chat' && unread && <i className="unread" aria-label={t('New messages')} />}
            </a>
          ))}
        </div>
        <div className="sidebar-foot">
          <div className={`sync ${sync}`}>{admin && draft ? t('Unsaved contributions') : sync === 'offline' && unsavedPrivateCount() > 0 ? t('Offline — contributions not sent yet. Keep this page open.') : t(SYNC_LABEL[sync])}</div>
        </div>
      </nav>
      <nav className="phone-tabs" aria-label={t('Main navigation')}>
        {tabs.map(path => (
          <a key={path} href={`#/${path}`} aria-current={!menuOpen && section === path ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
            <Icon name={(path || 'home') as IconName} />
            {t(NAV.find(([key]) => key === path)![1])}
            {path === 'chat' && unread && <i className="unread" aria-label={t('New messages')} />}
          </a>
        ))}
        <button aria-expanded={menuOpen} aria-controls="site-menu" onClick={() => setMenuOpen(!menuOpen)}>
          <span aria-hidden="true">{menuOpen ? '×' : '•••'}</span>{menuOpen ? t('Close') : t('More')}
        </button>
      </nav>
      <div className="top-actions no-print">
      <LiveIn />
      <SearchButton />
      <Bell {...bell} />
      <ProfileMenu name={me ? `${me.firstName} ${me.lastName}`.trim() : ''} email={auth.email} role={admin ? t('Admin') : t('View only')}
        admin={admin} church={db.churchName} onSignOut={confirmSignOut} />
      </div>
      <Player />
      <main inert={menuOpen}>
        {admin && draft && section !== 'finance' && section !== 'giving' && (
          <a className="notice draft-link" href="#/finance">{t('Unsaved contributions')} · {draft.period} →</a>
        )}
        <div className="page" key={`${section}/${id ?? ''}/${sub ?? ''}`}>
          <Suspense fallback={<p className="muted">{t('Loading…')}</p>}>{page}</Suspense>
        </div>
        <footer className="site-foot no-print">
          <div className="foot-top">
            <a className="foot-brand" href="#/">
              <ChoirMark />
              <span>{db.churchName}</span>
            </a>
            {footNext && (
              <a className="foot-next" href={`#/services/${footNext.id}`}>
                <small>{t('Next service')}</small>
                <strong>{footNext.title}</strong>
                <span>
                  {new Date(footNext.date + 'T00:00').toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })}
                  {footNext.time ? ` · ${fmtTime(footNext.time)}` : ''}
                </span>
              </a>
            )}
            {socialLinks.length > 0 && (
              <div className="foot-social">
                {socialLinks.map(([kind, url]) => (
                  <a key={kind} href={url} target="_blank" rel="noopener noreferrer" aria-label={SOCIALS[kind][0]} title={SOCIALS[kind][0]}>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d={SOCIAL_ICON[kind]} /></svg>
                  </a>
                ))}
              </div>
            )}
          </div>
          <nav className="foot-nav" aria-label={t('Main navigation')}>
            {NAV.map(([path, label]) => (
              <a key={path} href={`#/${path}`} aria-current={section === path ? 'page' : undefined}>
                {t(label)}
              </a>
            ))}
          </nav>
          <div className="foot-base">
            <small>© {new Date().getFullYear()} {db.churchName}</small>
            <LangSwitch />
          </div>
        </footer>
      </main>
      <Toasts />
    </div>
  )
}
