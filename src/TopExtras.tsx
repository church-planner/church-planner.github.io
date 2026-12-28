import { useEffect, useMemo, useState } from 'react'
import { t } from './i18n'
import { Icon } from './icons'
import { useDB } from './store'
import { Modal, fmtDate, fmtTime, fullName, today } from './ui'

const pad = (n: number) => String(n).padStart(2, '0')

/** Counts down to the next service; during the service it reads "Live now". */
export function LiveIn() {
  const db = useDB()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const next = useMemo(() => {
    const day = today()
    return db.plans
      .filter((p) => p.date >= day && p.time)
      .map((p) => ({ p, at: new Date(`${p.date}T${p.time}`).getTime() }))
      .filter((x) => !Number.isNaN(x.at))
      .sort((x, y) => x.at - y.at)
  }, [db.plans])
  // A service counts as live for two hours from its start.
  const one = next.find((x) => x.at + 2 * 3600_000 > now)
  if (!one) return null
  const left = Math.floor((one.at - now) / 1000)
  const d = Math.floor(left / 86400)
  const clock = `${d > 0 ? `${pad(d)}:` : ''}${pad(Math.floor((left % 86400) / 3600))}:${pad(Math.floor((left % 3600) / 60))}:${pad(left % 60)}`
  return (
    <a className={`live-in${left <= 0 ? ' now' : ''}`} href={`#/services/${one.p.id}`}
      title={`${one.p.title} · ${fmtDate(one.p.date, { weekday: 'long', month: 'long', day: 'numeric' })} · ${fmtTime(one.p.time)}`}>
      {left <= 0 ? <b>{t('Live now')}</b> : <><b>{t('Live in')}</b><span>{clock}</span></>}
    </a>
  )
}

/** One search box for people, songs, services and groups. */
export function SearchButton({ songs = true }: { songs?: boolean }) {
  const db = useDB()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const hit = (text: string) => text.toLowerCase().includes(needle)
  const results = !needle ? [] : [
    ...db.people.filter((p) => hit(fullName(p))).map((p) => ({ key: 'p' + p.id, kind: t('Person'), title: fullName(p), sub: [p.voice && t(p.voice), p.instrument].filter(Boolean).join(' · '), href: `#/people/${p.id}` })),
    ...db.plans.filter((p) => p.date >= today() && hit(`${p.title} ${fmtDate(p.date, { weekday: 'long', month: 'long', day: 'numeric' })}`)).map((p) => ({ key: 's' + p.id, kind: t('Service'), title: p.title, sub: `${fmtDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' })}${p.time ? ` · ${fmtTime(p.time)}` : ''}`, href: `#/services/${p.id}` })),
    ...(songs ? db.songs : []).filter((s) => hit(`${s.title} ${s.artist ?? ''}`)).map((s) => ({ key: 'm' + s.id, kind: t('Song'), title: s.title, sub: s.artist ?? '', href: `#/songs/${s.id}` })),
    ...db.groups.filter((g) => hit(g.name)).map((g) => ({ key: 'g' + g.id, kind: t('Group'), title: g.name, sub: '', href: `#/groups/${g.id}` })),
  ].slice(0, 12)
  const close = () => { setOpen(false); setQ('') }
  return (
    <>
      <button className="bell top-search" aria-label={t('Search')} onClick={() => setOpen(true)}><Icon name="search" size={20} /></button>
      {open && (
        <Modal title={t('Search')} onClose={close}>
          <div className="find">
            <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={songs ? t('People, songs, services, groups') : t('People, services, groups')}
              onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { location.hash = results[0].href; close() } }} />
            {needle && results.length === 0 && <p className="muted">{t('No matches.')}</p>}
            <ul>
              {results.map((r) => (
                <li key={r.key}>
                  <a href={r.href} onClick={close}>
                    <span className="grow"><strong>{r.title}</strong>{r.sub && <small>{r.sub}</small>}</span>
                    <em>{r.kind}</em>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </Modal>
      )}
    </>
  )
}
