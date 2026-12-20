import { useEffect, useState } from 'react'
import { useDB } from './store'
import Dashboard from './pages/Dashboard'
import People from './pages/People'
import Services from './pages/Services'
import PlanDetail from './pages/PlanDetail'
import Songs from './pages/Songs'
import Groups from './pages/Groups'
import GroupDetail from './pages/GroupDetail'
import Calendar from './pages/Calendar'
import CheckIns from './pages/CheckIns'
import Giving from './pages/Giving'
import Settings from './pages/Settings'

const NAV = [
  ['', 'Home'],
  ['people', 'People'],
  ['services', 'Services'],
  ['songs', 'Songs'],
  ['groups', 'Groups'],
  ['calendar', 'Calendar'],
  ['checkins', 'Check-Ins'],
  ['giving', 'Giving'],
  ['settings', 'Settings'],
] as const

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

export default function App() {
  const db = useDB()
  const [section = '', id] = useRoute()

  let page
  if (section === 'people') page = <People />
  else if (section === 'services') page = id ? <PlanDetail id={id} /> : <Services />
  else if (section === 'songs') page = <Songs />
  else if (section === 'groups') page = id ? <GroupDetail id={id} /> : <Groups />
  else if (section === 'calendar') page = <Calendar />
  else if (section === 'checkins') page = <CheckIns />
  else if (section === 'giving') page = <Giving />
  else if (section === 'settings') page = <Settings />
  else page = <Dashboard />

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">{db.churchName}</div>
        <div className="nav-links">
          {NAV.map(([path, label]) => (
            <a key={path} href={`#/${path}`} className={section === path ? 'active' : ''}>
              {label}
            </a>
          ))}
        </div>
      </nav>
      <main>{page}</main>
    </div>
  )
}
