import { Suspense, lazy, useEffect, useState } from 'react'
import { signOut, useAuth } from './auth'
import { t } from './i18n'
import { Login, Message, MfaChallenge, NewPassword, Pending } from './AuthScreens'
import { ChoirMark, Icon, type IconName } from './icons'
import { useSheetDraft, unsavedCount, unsavedPrivateCount, update, useDB, useSyncStatus, type SyncStatus } from './store'
import { Toasts, toast } from './ui'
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

const NAV = [
  ['', 'Home'],
  ['people', 'People'],
  ['services', 'Services'],
  ['songs', 'Songs'],
  ['groups', 'Groups'],
  ['calendar', 'Calendar'],
  ['checkins', 'Attendance'],
  ['finance', 'Cotisations'],
  ['settings', 'Settings'],
] as const

const SYNC_LABEL: Record<SyncStatus, string> = {
  local: '',
  loading: 'Loading…',
  saving: 'Saving…',
  saved: 'All changes saved',
  offline: 'Offline — changes saved on this device',
}

// Hash routing (#/people) works on any static host without server rewrites.
function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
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
  const [section = '', id, sub] = useRoute()
  const [menuOpen, setMenuOpen] = useState(false)
  const tabs = auth.status === 'member' && auth.role === 'admin' ? ['', 'services', 'checkins', 'songs'] : ['', 'songs', 'services', 'calendar']
  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 860px)')
    const reset = () => setMenuOpen(false)
    breakpoint.addEventListener('change', reset)
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('keydown', close); breakpoint.removeEventListener('change', reset) }
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [section, id, sub])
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

  // Reminders are timed in the church's time zone; the first admin's own zone is the starting value.
  const needsZone = auth.status === 'member' && auth.role === 'admin' && sync === 'saved' && !db.timezone
  useEffect(() => {
    if (needsZone) update((d) => (d.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone))
  }, [needsZone])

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
  if (section === 'people') page = <People />
  else if (section === 'services') page = id ? <PlanDetail id={id} edit={admin && sub === 'edit'} /> : <Services />
  else if (section === 'songs') page = <Songs playlists={id === 'playlists'} />
  else if (section === 'groups') page = id ? <GroupDetail id={id} /> : <Groups />
  else if (section === 'calendar') page = <Calendar requestedDay={id} />
  else if (section === 'checkins') page = <CheckIns />
  else if (section === 'finance' || section === 'giving') page = <Finance />
  else if (section === 'settings') page = <Settings />
  else page = <Dashboard />

  return (
    <div className={admin ? 'app' : 'app view-only'}>
      {/* The same drifting worship photos as the sign-in screen, behind every page. */}
      <div className="slides backdrop no-print" aria-hidden="true">
        {[5, 6, 2, 8, 10, 3, 12, 9, 11, 4, 1, 7].map((n, i) => (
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
              {path === 'settings' && !admin ? t('Account') : t(label)}
            </a>
          ))}
        </div>
        <div className="sidebar-foot">
          <div className={`sync ${sync}`}>{admin && draft ? t('Unsaved cotisations') : sync === 'offline' && unsavedPrivateCount() > 0 ? t('Offline — cotisations not sent yet. Keep this page open.') : t(SYNC_LABEL[sync])}</div>
          <div className="who-email">
            {auth.email} · {admin ? t('Admin') : t('View only')}
          </div>
          <button className="ghost sm" onClick={confirmSignOut}>
            {t('Sign out')}
          </button>
        </div>
      </nav>
      <nav className="phone-tabs" aria-label={t('Main navigation')}>
        {tabs.map(path => (
          <a key={path} href={`#/${path}`} aria-current={!menuOpen && section === path ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
            <Icon name={(path || 'home') as IconName} />
            {t(NAV.find(([key]) => key === path)![1])}
          </a>
        ))}
        <button aria-expanded={menuOpen} aria-controls="site-menu" onClick={() => setMenuOpen(!menuOpen)}>
          <span aria-hidden="true">{menuOpen ? '×' : '•••'}</span>{menuOpen ? t('Close') : t('More')}
        </button>
      </nav>
      <main inert={menuOpen}>
        {admin && draft && section !== 'finance' && section !== 'giving' && (
          <a className="notice draft-link" href="#/finance">{t('Unsaved cotisations')} · {draft.period} →</a>
        )}
        <div className="page" key={`${section}/${id ?? ''}/${sub ?? ''}`}>
          <Suspense fallback={<p className="muted">{t('Loading…')}</p>}>{page}</Suspense>
        </div>
        <footer className="site-foot no-print">
          <a className="foot-brand" href="#/">
            <ChoirMark />
            <span>{db.churchName}</span>
          </a>
          {[0, 3, 6].map(start => (
            <nav key={start} aria-label={t('Main navigation')}>
              {NAV.slice(start, start + 3).map(([path, label]) => (
                <a key={path} href={`#/${path}`} aria-current={section === path ? 'page' : undefined}>
                  {path === 'settings' && !admin ? t('Account') : t(label)}
                </a>
              ))}
            </nav>
          ))}
          <small>© {new Date().getFullYear()} {db.churchName}</small>
        </footer>
      </main>
      <Toasts />
    </div>
  )
}
