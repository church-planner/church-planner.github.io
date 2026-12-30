import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { signOut } from '../auth'
import { locale, t } from '../i18n'
import { cloudBackend, kidsLocked, kidsPin, setKidsLocked, setKidsPin, useKids, type Kids as KidsStore, type KidsAccess, type KidsBackend, type KidsLevel } from '../kids'
import {
  ageMonths, birthdayNear, checkInRows, cleanFamily, digits, matchFamilies, missedLately, openCheckIn, IMPORT_COLUMNS, looksDayFirst, readFamilies, recentDays, roomFor, sameFamily, serviceChoices,
  type Child, type Family, type KidsCheckIn, type KidsData, type KidsSettings,
} from '../logic/kids'
import { useDB } from '../store'
import { Avatar, Header, downloadFile, fmtDate, fmtTime, toast, today } from '../ui'
import './kids.css'

type AccessApi = KidsAccess & { assign: (target: string, choice: KidsLevel) => Promise<string> }
type Tab = 'checkin' | 'rooms' | 'families' | 'reports' | 'settings'

const newId = () => crypto.randomUUID()
/** "1 family, 2 children": the counts in words, right for one or many. */
const countText = (families: number, children: number) =>
  `${families === 1 ? t('1 family') : t('{n} families', { n: families })}, ${children === 1 ? t('1 child') : t('{n} children', { n: children })}`
const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { year: 'numeric', month: 'long', day: 'numeric' })
}
const ageText = (birth: string) => {
  const m = ageMonths(birth, today())
  return m === null ? t('Age not set') : m >= 12 ? t('{n} yr', { n: Math.floor(m / 12) }) : t('{n} mo', { n: m })
}
/** "0 09:00" → "Sunday 9:00 AM", in the device's language. */
function serviceText(key: string) {
  if (key === 'special') return t('Special event')
  const [day, time] = key.split(' ')
  const weekday = new Date(2023, 0, 1 + Number(day)).toLocaleDateString(locale(), { weekday: 'long' })
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${fmtTime(time)}`
}
const clock = (iso: string) => (iso ? new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : '')
const findChild = (data: KidsData, id: string) => {
  for (const family of data.families) for (const child of family.children) if (child.id === id) return { child, family }
  return undefined
}
const roomName = (s: KidsSettings, id: string) => s.rooms.find((r) => r.id === id)?.name ?? t('No room')
const firstVisit = (data: KidsData, r: KidsCheckIn) => data.families.find((f) => f.id === r.familyId)?.created === r.date
/** Parents and guardians, each phone number a link that starts a call on a phone. */
const Guardians = ({ family, text }: { family: Family; text?: string }) => (
  <div className="small muted">
    {family.guardians.map((g, i) => (
      <span key={i}>
        {i > 0 && ' · '}{g.name} <a href={`tel:${digits(g.phone)}`}>{g.phone}</a>
        {text && <> <a className="kids-sms" href={`sms:${digits(g.phone)}?&body=${encodeURIComponent(text)}`}>{t('Text')}</a></>}
      </span>
    ))}
  </div>
)
const releasedBy = (r: KidsCheckIn) => (!r.outAt ? '' : r.outHow === 'code' ? t('Tag code') : t('ID checked: {name}', { name: r.outBy }))

/** A window over the page. Unlike the planner's own, it stays usable for people who are not administrators. */
function KModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="overlay kids-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="ghost" onClick={onClose} aria-label={t('Close')}>✕</button>
        </div>
        <div className="kids kids-stack">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
const F = ({ label, children }: { label: string; children: ReactNode }) => <label className="kids-f"><span>{label}</span>{children}</label>

/** The name of the person signed in on this device, written on each check-in and pickup. */
const Staff = createContext('')
const byText = (who?: string) => (who === 'kiosk' ? t('Parent, on the locked screen') : who ?? '')

export default function Kids({ access, backend = cloudBackend, staff = '' }: { access: AccessApi; backend?: KidsBackend; staff?: string }) {
  if (access.level === 'none') {
    return (
      <div className="kids kids-stack">
        <Header title={t('Kids check-in')} />
        <div className="card kids-stack">
          <p>{access.manage
            ? t('You are not on the kids team, so children’s details are hidden from you. As an administrator you can choose who is.')
            : t('Kids check-in is for the children’s ministry team. Ask the Sunday school director for access.')}</p>
        </div>
        {access.manage && <AccessCard access={access} />}
      </div>
    )
  }
  return <Staff.Provider value={staff}><Team access={access} backend={backend} /></Staff.Provider>
}

function Team({ access, backend }: { access: AccessApi; backend: KidsBackend }) {
  const kids = useKids(backend, (message) => toast(t('That change was not saved: {message}', { message })))
  const [tab, setTab] = useState<Tab>('checkin')
  const [locked, setLocked] = useState(kidsLocked)
  const [ask, setAsk] = useState<'' | 'lock' | 'unlock'>('')
  const church = useDB().churchName
  useEffect(() => {
    const sync = () => setLocked(kidsLocked())
    addEventListener('cp-kids-lock', sync)
    return () => removeEventListener('cp-kids-lock', sync)
  }, [])

  const { data } = kids
  if (!data) return <div className="kids kids-stack"><Header title={t('Kids check-in')} /><p className="muted">{kids.failed ? t('Could not load the kids data. Check your connection.') : t('Loading…')}</p></div>

  const director = access.level === 'director'
  const tabs: [Tab, string][] = [['checkin', t('Check in')], ['rooms', t('Rooms & pickup')], ['families', t('Families')], ['reports', t('Reports')]]
  if (director || access.manage) tabs.push(['settings', t('Settings')])
  const here = data.checkins.filter((c) => c.date === today() && !c.outAt).length

  if (locked) {
    return createPortal(
      <div className="kids kids-kiosk">
        <div className="kids-kiosk-bar">
          <strong>{church} · {t('Kids check-in')}</strong>
          <button className="ghost" onClick={() => setAsk('unlock')}>{t('Unlock')}</button>
        </div>
        <div className="kids-kiosk-body"><CheckInFlow kids={kids} data={data} kiosk /></div>
        {ask === 'unlock' && <PinDialog mode="unlock" onClose={() => setAsk('')} />}
      </div>,
      document.body,
    )
  }
  return (
    <div className="kids kids-stack">
      <Header title={t('Kids check-in')} sub={here === 1 ? t('1 child in the building') : t('{n} children in the building', { n: here })}>
        <button onClick={() => (kidsPin() ? setKidsLocked(true) : setAsk('lock'))}>{t('Lock for parents')}</button>
      </Header>
      <div className="kids-sheet kids-stack">
      <div className="seg kids-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}{id === 'rooms' && here > 0 && <span className="kids-count">{here}</span>}
          </button>
        ))}
      </div>
      {kids.failed && <p className="notice bad">{t('Offline: what you see may be out of date, and changes cannot be saved.')}</p>}
      {tab === 'checkin' && director && !data.families.length && (
        <div className="card kids-stack">
          <h2>{t('Getting started')}</h2>
          <ol className="kids-steps">
            <li><b>{t('Set your rooms and service times.')}</b> {t('Open Settings. The rooms and ages there are only a starting point.')}</li>
            <li><b>{t('Choose your team.')}</b> {t('Also in Settings: everyone who will check children in or out needs kids access.')}</li>
            <li><b>{t('Add your families.')}</b> {t('Open Families to import a list you already have, or let parents register themselves on Sunday.')}</li>
            <li><b>{t('On Sunday, press “Lock for parents”.')}</b> {t('The device then shows parents only the check-in screen. Use a second device for Rooms & pickup.')}</li>
          </ol>
          <div className="kids-row"><button onClick={() => setTab('settings')}>{t('Open Settings')}</button><button onClick={() => setTab('families')}>{t('Open Families')}</button></div>
        </div>
      )}
      {tab === 'checkin' && <CheckInFlow kids={kids} data={data} />}
      {tab === 'rooms' && <Rooms kids={kids} data={data} />}
      {tab === 'families' && <Families kids={kids} data={data} director={director} />}
      {tab === 'reports' && <Reports kids={kids} data={data} />}
      {tab === 'settings' && (
        <div className="kids-stack">
          {director && <SettingsCard kids={kids} settings={data.settings} />}
          {access.manage && <AccessCard access={access} />}
        </div>
      )}
      </div>
      {ask === 'lock' && <PinDialog mode="set" onClose={() => setAsk('')} />}
    </div>
  )
}

/* ---------- lock for parents ---------- */
function PinDialog({ mode, onClose }: { mode: 'set' | 'unlock'; onClose: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  function submit() {
    if (mode === 'set') {
      if (!/^\d{4,}$/.test(pin)) return setError(t('Use at least 4 digits, numbers only.'))
      setKidsPin(pin)
      setKidsLocked(true)
    } else {
      if (pin !== kidsPin()) { setPin(''); return setError(t('That PIN is not right.')) }
      setKidsLocked(false)
    }
    onClose()
  }
  return (
    <KModal title={mode === 'set' ? t('Choose a volunteer PIN') : t('Volunteer PIN')} onClose={onClose}>
      {mode === 'set' && <p className="muted">{t('While locked, this device shows parents only the check-in screen. A volunteer enters this PIN to open everything else. The PIN is for this device.')}</p>}
      <F label={mode === 'set' ? t('PIN, at least 4 digits') : t('Enter the PIN to unlock')}>
        <input type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </F>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="kids-actions">
        {mode === 'unlock' && (
          <button className="ghost kids-left" onClick={() => { if (confirm(t('Sign out of this device? You will need your password to sign in again.'))) { setKidsLocked(false); void signOut() } }}>
            {t('Forgot the PIN? Sign out')}
          </button>
        )}
        <button onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" onClick={submit}>{mode === 'set' ? t('Save PIN and lock') : t('Unlock')}</button>
      </div>
    </KModal>
  )
}

/* ---------- check in ---------- */
function CheckInFlow({ kids, data, kiosk }: { kids: KidsStore; data: KidsData; kiosk?: boolean }) {
  const [query, setQuery] = useState('')
  const [familyId, setFamilyId] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [service, setService] = useState('')
  const [done, setDone] = useState<{ code: string; ids: string[] }>()
  const [form, setForm] = useState<Family | 'new'>()
  const [busy, setBusy] = useState(false)
  const reset = () => { setQuery(''); setFamilyId(''); setPicked(new Set()); setService(''); setDone(undefined) }
  // On a locked device the confirmation clears by itself, so the next parent does not see it.
  useEffect(() => {
    if (!done || !kiosk) return
    const timer = setTimeout(reset, 90000)
    return () => clearTimeout(timer)
  }, [done, kiosk])

  const family = data.families.find((f) => f.id === familyId)
  const now = new Date()
  const choices = serviceChoices(data.settings.services, now.getDay(), now.getHours() * 60 + now.getMinutes())
  const chosen = service || choices.pick

  const staff = useContext(Staff)
  async function checkIn() {
    if (!family || busy) return
    const rows = checkInRows(data, family, picked, chosen, today(), new Date().toISOString(), newId).map((r) => ({ ...r, inBy: kiosk ? 'kiosk' : staff }))
    if (!rows.length) return
    setBusy(true)
    const ok = await kids.saveCheckIns(rows)
    setBusy(false)
    if (ok) setDone({ code: rows[0].code, ids: rows.map((r) => r.id) })
  }

  const formWindow = form && (
    <FamilyForm family={form === 'new' ? undefined : form} settings={data.settings} others={data.families} simple={kiosk} onClose={() => setForm(undefined)}
      onSave={async (f) => { if (await kids.saveFamily(f)) { setForm(undefined); setFamilyId(f.id); setPicked(new Set()) } }} />
  )

  if (done) {
    const rows = data.checkins.filter((c) => done.ids.includes(c.id))
    return (
      <div className="kids-narrow kids-stack">
        <h2 className="kids-big kids-done"><span className="kids-tick" aria-hidden="true">✓</span>{t('You’re checked in!')}</h2>
        <div className="kids-codebox">
          <p>{t('Your pickup code')}</p>
          <p className="c">{done.code}</p>
          <p>{t('Keep the parent tag. You need it to pick up your child.')}</p>
        </div>
        <Tags data={data} rows={rows} code={done.code} onDone={reset} />
      </div>
    )
  }

  if (family) {
    const eligible = family.children.filter((c) => !openCheckIn(data.checkins, c.id, today()) && roomFor(c, data.settings.rooms, today()))
    return (
      <div className="kids-narrow kids-stack">
        <div className="kids-row kids-spread">
          <h2 className="kids-big">{t('{name} family', { name: family.name })}</h2>
          <button onClick={reset}>{t('Not my family')}</button>
        </div>
        <div className="kids-row kids-spread">
          <p className="muted">{t('Tap each child who is here today.')}</p>
          {eligible.length > 1 && (
            <button onClick={() => setPicked(new Set(picked.size === eligible.length ? [] : eligible.map((c) => c.id)))}>
              {picked.size === eligible.length ? t('Untick all') : t('Everyone is here')}
            </button>
          )}
        </div>
        {family.children.map((c) => {
          const open = openCheckIn(data.checkins, c.id, today())
          const room = roomFor(c, data.settings.rooms, today())
          const info = (
            <>
            <Avatar name={`${c.first} ${c.last}`} />
            <span className="grow">
              <b>{c.first} {c.last}</b>
              <span className="kids-row">
                <span className="kids-chip">{ageText(c.birth)}</span>
                {birthdayNear(c.birth, today()) && <span className="kids-chip sun">{t('Birthday this week')}</span>}
                <span className="kids-chip room">{room ? room.name : t('No room for this age')}</span>
                {c.allergies && <span className="kids-chip alert">{t('Allergy / medical: {what}', { what: c.allergies })}</span>}
              </span>
            </span>
            </>
          )
          if (open) return <div key={c.id} className="kids-kid in">{info}<span className="kids-chip ok">{t('Checked in · {room}', { room: roomName(data.settings, open.roomId) })}</span></div>
          if (!room) return <div key={c.id} className="kids-kid in">{info}<span className="muted small">{t('Please see a volunteer')}</span></div>
          return (
            <label key={c.id} className="kids-kid">
              <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => { const next = new Set(picked); if (e.target.checked) next.add(c.id); else next.delete(c.id); setPicked(next) }} />
              {info}
            </label>
          )
        })}
        <F label={t('Service')}>
          <select value={chosen} onChange={(e) => setService(e.target.value)}>
            {choices.list.map((key) => <option key={key} value={key}>{serviceText(key)}</option>)}
          </select>
        </F>
        <div className="kids-checkbar">
          <button className="primary kids-bigbtn" disabled={!picked.size || busy} onClick={() => void checkIn()}>
            {!picked.size ? t('Choose who is here today') : picked.size === 1 ? t('Check in 1 child') : t('Check in {n} children', { n: picked.size })}
          </button>
        </div>
        {!kiosk && <button className="ghost kids-start" onClick={() => setForm(family)}>{t('Edit this family')}</button>}
        {formWindow}
      </div>
    )
  }

  const found = matchFamilies(data.families, query)
  return (
    <div className="kids-narrow kids-stack">
      <h2 className="kids-big">{t('Welcome! Let’s check in.')}</h2>
      <p className="muted">{t('Type your family name, your child’s name or your phone number.')}</p>
      <input className="kids-search" type="text" autoComplete="off" autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder={t('Family name, child name or phone number')} aria-label={t('Find your family')} />
      <div className="card kids-list">
        {found.map((f) => (
          <button key={f.id} className="kids-item pick" onClick={() => { setFamilyId(f.id); setPicked(new Set()) }}>
            <span className="grow"><b>{t('{name} family', { name: f.name })}</b><br /><span className="muted">{f.children.map((c) => c.first).join(', ')}</span></span>
            <span className="muted small">{f.guardians.map((g) => g.name).join(' & ')}</span>
          </button>
        ))}
        {!found.length && query.trim().length >= 2 && <p className="muted kids-item">{t('No family found. Check the spelling, or register below.')}</p>}
        <div className="kids-item">
          <span className="grow"><b>{t('First time here?')}</b><br /><span className="muted">{t('Register your family in about a minute.')}</span></span>
          <button onClick={() => setForm('new')}>{t('Register my family')}</button>
        </div>
      </div>
      {formWindow}
    </div>
  )
}

/* ---------- tags ---------- */
function TagSheet({ data, rows, code }: { data: KidsData; rows: KidsCheckIn[]; code: string }) {
  const church = useDB().churchName
  const kids = rows.map((r) => ({ r, found: findChild(data, r.childId) })).filter((x) => x.found)
  if (!kids.length) return null
  const when = fmtDate(today(), { month: 'short', day: 'numeric', year: 'numeric' })
  return (
    <div className="kids-labels">
      {kids.map(({ r, found }) => (
        <div key={r.id} className="kids-label">
          <div className="nm">{found!.child.first}</div>
          <div className="ln">{found!.child.last} · {roomName(data.settings, r.roomId)} · {ageText(found!.child.birth)}{firstVisit(data, r) && <> · {t('FIRST VISIT')}</>}</div>
          {found!.child.allergies && <div className="al">{t('ALLERGY / MEDICAL: {what}', { what: found!.child.allergies })}</div>}
          {found!.child.notes && <div className="nt">{found!.child.notes}</div>}
          <div className="ft"><div>{serviceText(r.service)}<br />{when}<br />{found!.family.guardians[0]?.phone}</div><div className="cd">{code}</div></div>
        </div>
      ))}
      <div className="kids-label parent">
        <div className="ln">{t('PARENT PICKUP TAG')} · {church}</div>
        <div className="cd">{code}</div>
        <ul>{kids.map(({ r, found }) => <li key={r.id}>{found!.child.first} · {roomName(data.settings, r.roomId)}</li>)}</ul>
        <div className="ft"><div>{t('Show this tag to pick up your child.')}<br />{serviceText(kids[0].r.service)} · {when}</div></div>
      </div>
    </div>
  )
}

/** Prints only what is drawn in the `.kids-print` portal while `printing` is true; `roll` is one label per page. */
function usePrint(roll: boolean) {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (!printing) return
    const root = document.documentElement
    root.classList.add('kids-printing')
    root.classList.toggle('kids-roll', roll)
    const after = () => { root.classList.remove('kids-printing', 'kids-roll'); setPrinting(false) }
    addEventListener('afterprint', after, { once: true })
    window.print()
    return () => removeEventListener('afterprint', after)
  }, [printing])
  return [printing, setPrinting] as const
}

function Tags({ data, rows, code, onDone }: { data: KidsData; rows: KidsCheckIn[]; code: string; onDone?: () => void }) {
  const [printing, setPrinting] = usePrint(data.settings.labelMode === 'roll')
  return (
    <>
      <div className="kids-row">
        <button className="primary kids-bigbtn" onClick={() => setPrinting(true)}>{t('Print tags')}</button>
        {onDone && <button className="kids-bigbtn" onClick={onDone}>{t('Done')}</button>}
      </div>
      <TagSheet data={data} rows={rows} code={code} />
      {printing && createPortal(<div className="kids-print"><TagSheet data={data} rows={rows} code={code} /></div>, document.body)}
    </>
  )
}

/* ---------- rooms and pickup ---------- */
/** A paper list of one room: who is in it, what to watch for, who to call. The teacher's copy if the internet drops. */
function Roster({ data, room, rows }: { data: KidsData; room: string; rows: KidsCheckIn[] }) {
  const church = useDB().churchName
  return (
    <div className="kids-roster">
      <h1>{room}</h1>
      <p>{church} · {fmtDate(today(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {rows.length === 1 ? t('1 child') : t('{n} children', { n: rows.length })}</p>
      <table>
        <thead><tr><th>{t('Child')}</th><th>{t('Age')}</th><th>{t('Allergies and notes')}</th><th>{t('Parents')}</th><th>{t('Code')}</th><th>{t('In')}</th><th>{t('Out')}</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const found = findChild(data, r.childId)
            if (!found) return null
            return (
              <tr key={r.id}>
                <td><b>{found.child.first} {found.child.last}</b></td>
                <td>{ageText(found.child.birth)}</td>
                <td>{found.child.allergies && <b>{found.child.allergies}</b>}{found.child.allergies && found.child.notes && <br />}{found.child.notes}</td>
                <td>{found.family.guardians.map((g, i) => <div key={i}>{g.name} {g.phone}</div>)}</td>
                <td className="cd">{r.code}</td>
                <td>{clock(r.inAt)}</td>
                <td className="box" />
              </tr>
            )
          })}
        </tbody>
      </table>
      <p>{t('Release a child only to the adult holding the tag with the same code.')}</p>
    </div>
  )
}

function Rooms({ kids, data }: { kids: KidsStore; data: KidsData }) {
  const [code, setCode] = useState('')
  const [asked, setAsked] = useState('')
  const [pickup, setPickup] = useState<KidsCheckIn>()
  const [reprint, setReprint] = useState<KidsCheckIn>()
  const [find, setFind] = useState('')
  const staff = useContext(Staff)
  const [roster, setRoster] = useState<{ room: string; rows: KidsCheckIn[] }>()
  const [printing, setPrinting] = usePrint(false)
  useEffect(() => { if (!printing) setRoster(undefined) }, [printing])
  const inNow = data.checkins.filter((c) => c.date === today() && !c.outAt)
  const q = find.trim().toLocaleLowerCase()
  const shown = (r: KidsCheckIn) => {
    if (!q) return true
    const found = findChild(data, r.childId)
    return !!found && `${found.child.first} ${found.child.last} ${found.family.name}`.toLocaleLowerCase().includes(q)
  }
  const matches = asked ? inNow.filter((c) => c.code === asked) : []
  const release = (rows: KidsCheckIn[], outHow: 'code' | 'id', outBy: string) => {
    const outAt = new Date().toISOString()
    return kids.saveCheckIns(rows.map((r) => ({ ...r, outAt, outHow, outBy, outStaff: staff })))
  }
  const rooms = [...data.settings.rooms.map((r) => ({ ...r, known: true })), { id: '', name: t('No room'), min: 0, max: 0, capacity: 0, known: false }]
  return (
    <div className="kids-stack">
      <section className="card kids-stack">
        <h2>{t('Pick up by code')}</h2>
        <div className="kids-row">
          <input className="kids-code-in" type="text" maxLength={4} autoComplete="off" value={code} placeholder={t('Code on the parent tag')} aria-label={t('Code on the parent tag')}
            onChange={(e) => { setCode(e.target.value.toUpperCase()); setAsked('') }} onKeyDown={(e) => e.key === 'Enter' && setAsked(code.trim())} />
          <button className="primary" onClick={() => setAsked(code.trim())}>{t('Find children')}</button>
        </div>
        {asked && !matches.length && <p className="notice bad" role="alert">{t('No child is checked in with code {code}. Do not release a child without a matching tag.', { code: asked })}</p>}
        {matches.length > 0 && (
          <>
            <div className="kids-list">
              {matches.map((r) => {
                const found = findChild(data, r.childId)
                return <div key={r.id} className="kids-item"><span className="grow"><b>{found ? `${found.child.first} ${found.child.last}` : t('Removed child')}</b></span><span className="kids-chip room">{roomName(data.settings, r.roomId)}</span></div>
              })}
            </div>
            <button className="primary kids-start" onClick={async () => { if (await release(matches, 'code', '')) { setCode(''); setAsked('') } }}>
              {matches.length === 1 ? t('Check out this child') : t('Check out all {n}', { n: matches.length })}
            </button>
          </>
        )}
      </section>
      {inNow.length > 5 && <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Find a child in the rooms')} aria-label={t('Find a child in the rooms')} />}
      <div className="kids-grid">
        {rooms.map((room) => {
          const all = inNow.filter((c) => (data.settings.rooms.some((r) => r.id === c.roomId) ? c.roomId : '') === room.id)
          const rows = all.filter(shown)
          if (!room.known && !all.length) return null
          if (q && !rows.length) return null
          const alerts = all.filter((r) => findChild(data, r.childId)?.child.allergies).length
          return (
            <section key={room.id} className="card kids-stack">
              <div className="kids-row kids-spread">
                <div><h2>{room.name}</h2>{room.known && <span className="muted small">{t('Ages {min} to {max}', { min: room.min, max: room.max })}</span>}</div>
                <div className="kids-stat">
                  <b>{all.length}{room.capacity ? <small> / {room.capacity}</small> : null}</b>
                  {room.capacity && all.length >= room.capacity ? <span className="kids-chip alert">{t('Room is full')}</span> : <span className="muted small">{t('here now')}</span>}
                </div>
              </div>
              {all.length > 0 && (
                <div className="kids-row">
                  {alerts > 0 && <span className="kids-chip alert">{alerts === 1 ? t('1 allergy or medical need') : t('{n} allergies or medical needs', { n: alerts })}</span>}
                  <button className="sm" onClick={() => { setRoster({ room: room.name, rows: all }); setPrinting(true) }}>{t('Print room list')}</button>
                </div>
              )}
              {!rows.length ? <p className="muted">{t('No children checked in.')}</p> : (
                <div className="kids-list">
                  {rows.map((r) => {
                    const found = findChild(data, r.childId)
                    if (!found) return null
                    return (
                      <div key={r.id} className="kids-item">
                        <span className="grow">
                          <b>{found.child.first} {found.child.last}</b> <span className="muted small">{ageText(found.child.birth)} · {t('in at {time}', { time: clock(r.inAt) })}</span>
                          <div className="kids-row">
                            {firstVisit(data, r) && <span className="kids-chip ok">{t('First visit')}</span>}
                            {birthdayNear(found.child.birth, today()) && <span className="kids-chip sun">{t('Birthday this week')}</span>}
                            {found.child.allergies && <span className="kids-chip alert">{t('Allergy / medical: {what}', { what: found.child.allergies })}</span>}
                          </div>
                          {found.child.notes && <div className="small">{found.child.notes}</div>}
                          <Guardians family={found.family} text={t('{child} needs you in {room}. Please come to the kids area.', { child: found.child.first, room: room.name })} />
                        </span>
                        <span className="kids-chip code">{r.code}</span>
                        <span className="kids-acts">
                          <button className="sm" onClick={() => setReprint(r)}>{t('Tags')}</button>
                          <button className="sm" onClick={() => setPickup(r)}>{t('Check out')}</button>
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}
      </div>
      {roster && createPortal(<div className="kids-print"><Roster data={data} room={roster.room} rows={roster.rows} /></div>, document.body)}
      {pickup && (
        <PickupDialog data={data} row={pickup} onClose={() => setPickup(undefined)}
          onRelease={async (how, by) => { if (await release([pickup], how, by)) setPickup(undefined) }}
          onMove={async (roomId) => { if (await kids.saveCheckIns([{ ...pickup, roomId }])) setPickup(undefined) }}
          onUndo={async () => { if (await kids.saveCheckIns([{ ...pickup, outAt: new Date().toISOString(), outHow: 'mistake', outBy: '' }])) setPickup(undefined) }} />
      )}
      {reprint && (
        <KModal title={t('Print tags again')} onClose={() => setReprint(undefined)}>
          <Tags data={data} rows={inNow.filter((c) => c.code === reprint.code && c.familyId === reprint.familyId)} code={reprint.code} />
        </KModal>
      )}
    </div>
  )
}

function PickupDialog({ data, row, onClose, onRelease, onMove, onUndo }: {
  data: KidsData; row: KidsCheckIn; onClose: () => void; onRelease: (how: 'code' | 'id', by: string) => void; onMove: (roomId: string) => void; onUndo: () => void
}) {
  const [room, setRoom] = useState(row.roomId)
  const [code, setCode] = useState('')
  const [who, setWho] = useState('')
  const [error, setError] = useState('')
  const found = findChild(data, row.childId)
  if (!found) return null
  return (
    <KModal title={t('Check out {name}', { name: `${found.child.first} ${found.child.last}` })} onClose={onClose}>
      <p className="muted">
        {t('Guardians: {names}', { names: found.family.guardians.map((g) => g.name).join(', ') })}
        {found.family.pickup && <><br />{t('Also allowed to pick up: {names}', { names: found.family.pickup })}</>}
      </p>
      <F label={t('Type the code from the parent’s tag')}>
        <input className="kids-code-in" type="text" maxLength={4} autoComplete="off" autoFocus value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setError('') }} />
      </F>
      <button className="primary" onClick={() => (code.trim() === row.code ? onRelease('code', '') : setError(t('That code does not match this child. Do not release the child.')))}>{t('Code matches, check out')}</button>
      <hr />
      <h3>{t('Parent lost the tag?')}</h3>
      <p className="muted small">{t('Check photo ID against the guardians above, then record who is taking the child. This is saved in the report.')}</p>
      <F label={t('Who is picking up')}><input type="text" value={who} placeholder={t('Full name of the adult')} onChange={(e) => { setWho(e.target.value); setError('') }} /></F>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="kids-actions">
        <button onClick={onClose}>{t('Cancel')}</button>
        <button className="danger" onClick={() => (who.trim().length < 3 ? setError(t('Write the full name of the adult picking up.')) : onRelease('id', who.trim()))}>{t('Check out without tag')}</button>
      </div>
      <details className="kids-more">
        <summary>{t('Move to another room, or undo this check-in')}</summary>
        <div className="kids-stack">
          <div className="kids-row">
            <select value={room} aria-label={t('Room')} onChange={(e) => setRoom(e.target.value)}>
              {data.settings.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <button disabled={room === row.roomId} onClick={() => onMove(room)}>{t('Move to this room')}</button>
          </div>
          <p className="muted small">{t('The room on the child’s printed tag stays the same. Print the tags again if the teachers need it.')}</p>
          <button className="kids-left" onClick={() => { if (confirm(t('Undo the check-in of {name}? Use this only if the child was checked in by mistake and is not here.', { name: found.child.first }))) onUndo() }}>{t('Checked in by mistake, undo')}</button>
        </div>
      </details>
    </KModal>
  )
}

/* ---------- families ---------- */
function Families({ kids, data, director }: { kids: KidsStore; data: KidsData; director: boolean }) {
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<Family | 'new'>()
  const [importing, setImporting] = useState(false)
  const q = query.trim().toLocaleLowerCase()
  const list = data.families
    .filter((f) => !q || [f.name, ...f.guardians.map((g) => `${g.name} ${g.phone}`), ...f.children.map((c) => c.first)].join(' ').toLocaleLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name))
  const children = data.families.reduce((n, f) => n + f.children.length, 0)
  const lastCame = useMemo(() => {
    const last = new Map<string, string>()
    for (const c of data.checkins) if (c.date > (last.get(c.familyId) ?? '')) last.set(c.familyId, c.date)
    return last
  }, [data.checkins])
  const came = (f: Family) => {
    const last = lastCame.get(f.id)
    if (last === today()) return t('Here today')
    if (last) return t('Last came {date}', { date: fmtDate(last, { weekday: 'short', month: 'short', day: 'numeric' }) })
    return f.created === today() ? t('Registered today') : t('Not here in the last six weeks')
  }
  return (
    <div className="kids-stack">
      <div className="kids-row kids-spread">
        <p className="muted">{countText(data.families.length, children)}</p>
        <div className="kids-row">
          {director && <button onClick={() => setImporting(true)}>{t('Import a list')}</button>}
          <button className="primary" onClick={() => setForm('new')}>{t('Add a family')}</button>
        </div>
      </div>
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search families')} aria-label={t('Search families')} />
      <div className="card kids-list">
        {list.map((f) => (
          <div key={f.id} className="kids-item">
            <span className="grow"><b>{f.name}</b><br /><span className="muted small">{f.guardians.map((g) => `${g.name} ${g.phone}`).join(' · ')}<br />{came(f)}</span></span>
            <span className="kids-row grow2">{f.children.map((c) => <span key={c.id} className={c.allergies ? 'kids-chip alert' : 'kids-chip'}>{c.first}, {ageText(c.birth)}</span>)}</span>
            <button className="sm" onClick={() => setForm(f)}>{t('Edit')}</button>
          </div>
        ))}
        {!list.length && <p className="muted kids-item">{data.families.length ? t('No family matches that search.') : t('No families yet. Add the first one.')}</p>}
      </div>
      {importing && <ImportDialog kids={kids} existing={data.families} onClose={() => setImporting(false)} />}
      {form && (
        <FamilyForm family={form === 'new' ? undefined : form} settings={data.settings} others={data.families} onClose={() => setForm(undefined)}
          onSave={async (f) => { if (await kids.saveFamily(f)) setForm(undefined) }}
          onDelete={director && form !== 'new' ? async () => { if (await kids.removeFamily(form.id)) setForm(undefined) } : undefined} />
      )}
    </div>
  )
}

function ImportDialog({ kids, existing, onClose }: { kids: KidsStore; existing: Family[]; onClose: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [order, setOrder] = useState<'mdy' | 'dmy'>()
  const dayFirst = order ? order === 'dmy' : looksDayFirst(text)
  const found = useMemo(() => readFamilies(text, existing, today(), newId, dayFirst), [text, existing, dayFirst])
  const template = () => downloadFile('kids-families-template.csv', '\ufeff' + [IMPORT_COLUMNS.map((c) => t(c)).join(','), 'Sample,Mary Sample,555-010-0000,Anna,2019-03-14,Peanuts', 'Sample,Mary Sample,555-010-0000,Ben,2021-11-02,'].join('\r\n'), 'text/csv')
  const pick = (file?: File) => { if (file) void file.text().then(setText) }
  return (
    <KModal title={t('Import a list of families')} onClose={onClose}>
      <p className="muted">{t('Use a spreadsheet with one row per child and these columns, in this order:')}</p>
      <p className="kids-row">{IMPORT_COLUMNS.map((c) => <span key={c} className="kids-chip">{t(c)}</span>)}</p>
      <p className="muted small">{t('Children with the same family name and phone are put in one family.')}</p>
      <div className="kids-row">
        <button onClick={template}>{t('Download a template')}</button>
        <label className="kids-file"><span>{t('Choose a .csv file')}</span><input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => pick(e.target.files?.[0])} /></label>
      </div>
      <F label={t('Or copy the rows from your spreadsheet and paste them here')}>
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      </F>
      <F label={t('How dates are written in your list')}>
        <select value={dayFirst ? 'dmy' : 'mdy'} onChange={(e) => setOrder(e.target.value as 'mdy' | 'dmy')}>
          <option value="mdy">{t('Month first: 3/14/2019')}</option>
          <option value="dmy">{t('Day first: 14/3/2019')}</option>
        </select>
      </F>
      {text.trim() && (
        <div className="kids-stack">
          <p><b>{countText(found.families.length, found.children)}</b> {t('ready to import.')}</p>
          {found.families.length > 0 && (
            <div>
              <p className="muted small">{t('Check the birth dates before importing:')}</p>
              <ul className="kids-preview">
                {found.families.flatMap((f) => f.children.map((c) => ({ f, c }))).slice(0, 6).map(({ f, c }) => (
                  <li key={c.id}><b>{c.first} {f.name}</b><span>{longDate(c.birth)} · {ageText(c.birth)}</span></li>
                ))}
              </ul>
              {found.children > 6 && <p className="muted small">{t('and {n} more', { n: found.children - 6 })}</p>}
            </div>
          )}
          {found.skipped > 0 && <p className="muted small">{t('Already registered with the same phone number, so skipped: {n}', { n: found.skipped })}</p>}
          {found.bad.length > 0 && <p className="notice" role="alert">{t('These rows cannot be used and will be left out: {rows}. Each row needs a family name, a parent, a phone number, a child’s first name and a real birth date.', { rows: found.bad.slice(0, 20).join(', ') + (found.bad.length > 20 ? '…' : '') })}</p>}
        </div>
      )}
      <div className="kids-actions">
        <button onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" disabled={!found.families.length || busy} onClick={async () => { setBusy(true); const ok = await kids.saveFamilies(found.families); setBusy(false); if (ok) { toast(countText(found.families.length, found.children)); onClose() } }}>
          {t('Import')}
        </button>
      </div>
    </KModal>
  )
}

const blankChild = (): Child => ({ id: newId(), first: '', last: '', birth: '', roomId: '', allergies: '', notes: '' })

function FamilyForm({ family, settings, others, simple, onSave, onDelete, onClose }: {
  family?: Family; settings: KidsSettings; others: Family[]; simple?: boolean; onSave: (f: Family) => void; onDelete?: () => void; onClose: () => void
}) {
  const [d, setD] = useState<Family>(() => {
    const start: Family = family ? structuredClone(family) : { id: newId(), name: '', guardians: [], pickup: '', created: today(), children: [blankChild()] }
    while (start.guardians.length < 2) start.guardians.push({ name: '', phone: '' })
    return start
  })
  const [error, setError] = useState('')
  const twin = family ? undefined : sameFamily(others, d)
  const guardian = (i: number, key: 'name' | 'phone', value: string) => setD({ ...d, guardians: d.guardians.map((g, n) => (n === i ? { ...g, [key]: value } : g)) })
  const child = (i: number, patch: Partial<Child>) => setD({ ...d, children: d.children.map((c, n) => (n === i ? { ...c, ...patch } : c)) })
  function save() {
    const { family: clean, problem } = cleanFamily(d, today())
    if (problem) return setError({ name: t('Enter the family name.'), guardian: t('Enter a parent or guardian with a phone number.'), child: t('Each child needs a first name and a birth date.') }[problem])
    onSave(clean)
  }
  return (
    <KModal title={family ? t('Edit family') : t('Register a family')} onClose={onClose}>
      <F label={t('Family name')}><input type="text" autoFocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></F>
      <div className="kids-two">
        <F label={t('Parent or guardian')}><input type="text" autoComplete="off" value={d.guardians[0].name} onChange={(e) => guardian(0, 'name', e.target.value)} /></F>
        <F label={t('Mobile phone')}><input type="tel" autoComplete="off" value={d.guardians[0].phone} onChange={(e) => guardian(0, 'phone', e.target.value)} /></F>
        <F label={t('Second parent or guardian (optional)')}><input type="text" autoComplete="off" value={d.guardians[1].name} onChange={(e) => guardian(1, 'name', e.target.value)} /></F>
        <F label={t('Mobile phone')}><input type="tel" autoComplete="off" value={d.guardians[1].phone} onChange={(e) => guardian(1, 'phone', e.target.value)} /></F>
      </div>
      {twin && <p className="notice" role="alert">{t('The {name} family is already registered with this phone number. Close this and search for it instead of registering again.', { name: twin.name })}</p>}
      <F label={t('Other adults allowed to pick up (optional)')}><input type="text" value={d.pickup} onChange={(e) => setD({ ...d, pickup: e.target.value })} /></F>
      {d.children.map((c, i) => (
        <div key={c.id} className="kids-childrow">
          <div className="kids-row kids-spread">
            <h3>{t('Child {n}', { n: i + 1 })}</h3>
            {d.children.length > 1 && <button className="ghost sm" onClick={() => setD({ ...d, children: d.children.filter((x) => x !== c) })}>{t('Remove')}</button>}
          </div>
          <div className="kids-two">
            <F label={t('First name')}><input type="text" value={c.first} onChange={(e) => child(i, { first: e.target.value })} /></F>
            <F label={t('Last name (if different)')}><input type="text" value={c.last} onChange={(e) => child(i, { last: e.target.value })} /></F>
            <F label={t('Birth date')}><input type="date" max={today()} value={c.birth} onChange={(e) => child(i, { birth: e.target.value })} /></F>
            {!simple && (
              <F label={t('Room')}>
                <select value={c.roomId} onChange={(e) => child(i, { roomId: e.target.value })}>
                  <option value="">{t('By age (automatic)')}</option>
                  {settings.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </F>
            )}
          </div>
          <F label={t('Allergies or medical needs')}><input type="text" value={c.allergies} placeholder={t('Leave empty if none')} onChange={(e) => child(i, { allergies: e.target.value })} /></F>
          <F label={t('Anything else we should know')}><input type="text" value={c.notes} onChange={(e) => child(i, { notes: e.target.value })} /></F>
        </div>
      ))}
      <button className="kids-start" onClick={() => setD({ ...d, children: [...d.children, blankChild()] })}>{t('Add another child')}</button>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="kids-actions">
        {onDelete && (
          <button className="danger kids-left" onClick={() => confirm(t('Delete the {name} family? The family, its children and their check-in history are removed for everyone. This cannot be undone.', { name: d.name })) && onDelete()}>
            {t('Delete family')}
          </button>
        )}
        <button onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" onClick={save}>{family ? t('Save changes') : t('Save family')}</button>
      </div>
    </KModal>
  )
}

/* ---------- reports ---------- */
function Reports({ kids, data }: { kids: KidsStore; data: KidsData }) {
  const [date, setDate] = useState(today)
  const [older, setOlder] = useState<{ date: string; rows: KidsCheckIn[] }>()
  const oldest = useMemo(() => data.checkins.reduce((min, c) => (c.date < min ? c.date : min), today()), [data.checkins])
  const request = useRef(0)
  // Recent weeks are already here; an older day is fetched when asked for.
  useEffect(() => {
    if (date >= oldest) return
    const mine = ++request.current
    void kids.day(date).then((rows) => { if (mine === request.current) setOlder({ date, rows }) }).catch(() => toast(t('Could not load that day.')))
  }, [date, oldest])
  const raw = [...(date >= oldest ? data.checkins.filter((c) => c.date === date) : older?.date === date ? older.rows : [])].sort((a, b) => a.inAt.localeCompare(b.inAt))
  const head = [t('Child'), t('Room'), t('Service'), t('In'), t('Checked in by'), t('Out'), t('Released by'), t('Checked out by'), t('Code')]
  const line = (r: KidsCheckIn) => {
    const found = findChild(data, r.childId)
    return [found ? `${found.child.first} ${found.child.last}` : t('Removed child'), roomName(data.settings, r.roomId), serviceText(r.service), clock(r.inAt), byText(r.inBy), clock(r.outAt) || t('Still here'), releasedBy(r), byText(r.outStaff), r.code]
  }
  const rows = raw.map(line)
  const sheet = (name: string, table: string[][]) => downloadFile(name, '\ufeff' + table.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\r\n'), 'text/csv')
  const everything = () => sheet(`kids-check-in-${oldest}-to-${today()}.csv`, [[t('Date'), ...head], ...[...data.checkins].sort((a, b) => a.inAt.localeCompare(b.inAt)).map((r) => [r.date, ...line(r)])])
  const recent = useMemo(() => recentDays(data), [data])
  const missed = useMemo(() => missedLately(data, today()), [data])
  const firstTime = data.families.filter((f) => f.created === date && raw.some((c) => c.familyId === f.id)).length
  const csv = () => sheet(`kids-check-in-${date}.csv`, [head, ...rows])
  const stats: [number, string][] = [
    [raw.length, t('children checked in')], [raw.filter((c) => !c.outAt).length, t('not picked up yet')],
    [firstTime, t('first-time families')], [raw.filter((c) => c.outAt && c.outHow !== 'code').length, t('released without a tag')],
  ]
  return (
    <div className="kids-stack">
      <div className="kids-row kids-spread">
        <F label={t('Day')}><input type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value || today())} /></F>
        <button disabled={!rows.length} onClick={csv}>{t('Download spreadsheet')}</button>
      </div>
      <div className="card kids-stats">{stats.map(([n, label]) => <div key={label} className="kids-stat left"><b>{n}</b><span className="muted">{label}</span></div>)}</div>
      <div className="card kids-row">
        {data.settings.rooms.map((r) => <span key={r.id} className="kids-chip room lg">{r.name}: {raw.filter((c) => c.roomId === r.id).length}</span>)}
      </div>
      <div className="card kids-tablewrap">
        {!rows.length ? <p className="muted">{t('No check-ins on this day.')}</p> : (
          <table className="kids-cards">
            <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={raw[i].id}>{r.map((v, n) => (v || n === 0 ? <td key={n} data-label={head[n]}>{v}</td> : <td key={n} className="empty" />))}</tr>)}</tbody>
          </table>
        )}
      </div>
      {recent.length > 0 && (
        <div className="card kids-stack kids-tablewrap">
          <div className="kids-row kids-spread"><h2>{t('Recent days')}</h2><button onClick={everything}>{t('Download the last six weeks')}</button></div>
          <table>
            <thead><tr><th>{t('Day')}</th><th>{t('Children')}</th><th>{t('First-time families')}</th></tr></thead>
            <tbody>
              {recent.map((d) => (
                <tr key={d.date}>
                  <td><button className="ghost sm" onClick={() => { setDate(d.date); scrollTo({ top: 0 }) }}>{fmtDate(d.date)}</button></td>
                  <td>{d.children}</td><td>{d.firstTime}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="card kids-stack">
        <h2>{t('Not seen for three weeks')}</h2>
        <p className="muted">{t('Children who came in the last six weeks but not in the last three. A call from their teacher goes a long way.')}</p>
        {!missed.length ? <p className="muted">{t('Nobody to follow up right now.')}</p> : (
          <div className="kids-list">
            {missed.map((m) => (
              <div key={m.child.id} className="kids-item">
                <span className="grow"><b>{m.child.first} {m.child.last}</b><br /><span className="muted small">{t('Last came {date}', { date: fmtDate(m.last, { weekday: 'short', month: 'short', day: 'numeric' }) })}</span></span>
                <span className="grow"><Guardians family={m.family} /></span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- settings (director) ---------- */
function SettingsCard({ kids, settings }: { kids: KidsStore; settings: KidsSettings }) {
  const [d, setD] = useState<KidsSettings>(() => structuredClone(settings))
  const [saved, setSaved] = useState(true)
  const edit = (next: KidsSettings) => { setD(next); setSaved(false) }
  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => new Date(2023, 0, 1 + n).toLocaleDateString(locale(), { weekday: 'long' }))
  async function save() {
    const clean: KidsSettings = {
      ...d,
      rooms: d.rooms.map((r) => ({ ...r, name: r.name.trim() || t('Room'), min: Math.max(0, Math.min(r.min, r.max)), max: Math.max(r.min, r.max, 0) })),
    }
    if (await kids.saveSettings(clean)) { setD(clean); setSaved(true); toast(t('Kids settings saved.')) }
  }
  return (
    <section className="card kids-stack">
      <h2>{t('Rooms')}</h2>
      <p className="muted">{t('Each child goes to the first room whose ages fit, unless a room is chosen for them in Families.')}</p>
      {d.rooms.map((r, i) => (
        <div key={r.id} className="kids-row kids-end">
          <div className="grow2"><F label={t('Room name')}><input type="text" value={r.name} onChange={(e) => edit({ ...d, rooms: d.rooms.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)) })} /></F></div>
          <div className="kids-num"><F label={t('From age')}><input type="number" min={0} max={18} value={r.min} onChange={(e) => edit({ ...d, rooms: d.rooms.map((x, n) => (n === i ? { ...x, min: Number(e.target.value) || 0 } : x)) })} /></F></div>
          <div className="kids-num"><F label={t('To age')}><input type="number" min={0} max={18} value={r.max} onChange={(e) => edit({ ...d, rooms: d.rooms.map((x, n) => (n === i ? { ...x, max: Number(e.target.value) || 0 } : x)) })} /></F></div>
          <div className="kids-num"><F label={t('Most children')}><input type="number" min={0} max={200} value={r.capacity || ''} placeholder={t('No limit')} onChange={(e) => edit({ ...d, rooms: d.rooms.map((x, n) => (n === i ? { ...x, capacity: Math.max(0, Number(e.target.value) || 0) } : x)) })} /></F></div>
          <button className="ghost sm" disabled={d.rooms.length < 2} onClick={() => edit({ ...d, rooms: d.rooms.filter((x) => x !== r) })}>{t('Remove')}</button>
        </div>
      ))}
      <button className="kids-start" onClick={() => edit({ ...d, rooms: [...d.rooms, { id: newId(), name: '', min: 0, max: 0 }] })}>{t('Add a room')}</button>
      <hr />
      <h2>{t('Services with kids check-in')}</h2>
      <p className="muted">{t('Check-in suggests the service that is about to start.')}</p>
      {d.services.map((s, i) => (
        <div key={s.id} className="kids-row kids-end">
          <div className="grow2"><F label={t('Day')}>
            <select value={s.day} onChange={(e) => edit({ ...d, services: d.services.map((x, n) => (n === i ? { ...x, day: Number(e.target.value) } : x)) })}>
              {days.map((name, n) => <option key={n} value={n}>{name}</option>)}
            </select>
          </F></div>
          <div className="grow"><F label={t('Starts at')}><input type="time" value={s.time} onChange={(e) => e.target.value && edit({ ...d, services: d.services.map((x, n) => (n === i ? { ...x, time: e.target.value } : x)) })} /></F></div>
          <button className="ghost sm" disabled={d.services.length < 2} onClick={() => edit({ ...d, services: d.services.filter((x) => x !== s) })}>{t('Remove')}</button>
        </div>
      ))}
      <button className="kids-start" onClick={() => edit({ ...d, services: [...d.services, { id: newId(), day: 0, time: '10:00' }] })}>{t('Add a service')}</button>
      <hr />
      <h2>{t('Tags')}</h2>
      <F label={t('Print on')}>
        <select value={d.labelMode} onChange={(e) => edit({ ...d, labelMode: e.target.value as KidsSettings['labelMode'] })}>
          <option value="roll">{t('A label printer, one tag per label (about 100 × 62 mm)')}</option>
          <option value="sheet">{t('A regular printer, several tags per page')}</option>
        </select>
      </F>
      <div className="kids-row"><button className="primary" disabled={saved} onClick={() => void save()}>{t('Save kids settings')}</button>{saved && <span className="muted small">{t('All changes saved')}</span>}</div>
    </section>
  )
}

/* ---------- who has access ---------- */
function AccessCard({ access }: { access: AccessApi }) {
  const [busy, setBusy] = useState(false)
  const label = (l: KidsLevel) => ({ director: t('Sunday school director'), volunteer: t('Kids volunteer'), none: t('No kids access') })[l]
  async function assign(id: string, who: string, level: KidsLevel) {
    if (busy || !confirm(t('Change kids access for {who} to “{level}”?', { who, level: label(level) }))) return
    setBusy(true)
    const problem = await access.assign(id, level)
    setBusy(false)
    if (problem) toast(/LastDirector/.test(problem) ? t('There must always be a director. Make someone else director first.') : t('That change was not saved: {message}', { message: problem }))
  }
  const order = { director: 0, volunteer: 1, none: 2 }
  const people = [...access.people].sort((a, b) => order[a.level] - order[b.level] || (a.name || a.email).localeCompare(b.name || b.email))
  return (
    <section className="card kids-stack">
      <h2>{t('Who can use kids check-in')}</h2>
      <p className="muted">{t('Only these people can see children’s details. The director also sets rooms and services, deletes families and chooses the team. Volunteers check children in and out.')}</p>
      <div className="kids-list">
        {people.map((p) => (
          <div key={p.id} className="kids-item">
            <span className="grow"><b>{p.name || p.email}</b>{p.name && <><br /><span className="muted small">{p.email}</span></>}</span>
            <select value={p.level} disabled={busy} aria-label={t('Kids access for {who}', { who: p.name || p.email })} onChange={(e) => void assign(p.id, p.name || p.email, e.target.value as KidsLevel)}>
              {(['director', 'volunteer', 'none'] as const).map((l) => <option key={l} value={l}>{label(l)}</option>)}
            </select>
          </div>
        ))}
      </div>
    </section>
  )
}
