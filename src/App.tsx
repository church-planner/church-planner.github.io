import { Suspense, lazy, useEffect, useState } from 'react'
import { signOut, useAuth } from './auth'
import { t } from './i18n'
import { Login, Message, MfaChallenge, NewPassword, Pending } from './AuthScreens'
import { Icon, type IconName } from './icons'
import { unsavedCount, unsavedPrivateCount, update, useDB, useSyncStatus, type SyncStatus } from './store'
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
  const [section = '', id, sub] = useRoute()
  const [menuOpen, setMenuOpen] = useState(false)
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
  else if (section === 'songs') page = <Songs />
  else if (section === 'groups') page = id ? <GroupDetail id={id} /> : <Groups />
  else if (section === 'calendar') page = <Calendar />
  else if (section === 'checkins') page = <CheckIns />
  else if (section === 'finance' || section === 'giving') page = <Finance />
  else if (section === 'settings') page = <Settings />
  else page = <Dashboard />

  return (
    <div className={admin ? 'app' : 'app view-only'}>
      <nav className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <button className="menu-btn" aria-label={menuOpen ? t('Close menu') : t('Open menu')} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          <span />
          <span />
          <span />
        </button>
        <div className="brand">
          <span className="brand-mark">{(db.churchName.trim()[0] ?? 'C').toUpperCase()}</span>
          {db.churchName}
        </div>
        <div className="nav-links">
          {NAV.map(([path, label]) => (
            <a key={path} href={`#/${path}`} className={section === path ? 'active' : ''}>
              <Icon name={(path === 'finance' ? 'giving' : path || 'home') as IconName} />
              {path === 'settings' && !admin ? t('Account') : t(label)}
            </a>
          ))}
        </div>
        <div className="sidebar-foot">
          <div className={`sync ${sync}`}>{sync === 'offline' && unsavedPrivateCount() > 0 ? t('Offline — cotisations not sent yet. Keep this page open.') : t(SYNC_LABEL[sync])}</div>
          <div className="who-email">
            {auth.email} · {admin ? t('Admin') : t('View only')}
          </div>
          <button className="ghost sm" onClick={confirmSignOut}>
            {t('Sign out')}
          </button>
        </div>
      </nav>
      <main>
        <div className="page" key={`${section}/${id ?? ''}/${sub ?? ''}`}>
          <Suspense fallback={<p className="muted">{t('Loading…')}</p>}>{page}</Suspense>
        </div>
      </main>
      <Toasts />
    </div>
  )
}
