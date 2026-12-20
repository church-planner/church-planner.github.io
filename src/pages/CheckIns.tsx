import { useState } from 'react'
import { remove, save, uid, update, useDB } from '../store'
import { Avatar, Empty, Header, byName, fullName, today } from '../ui'

// Letters and digits that are hard to confuse when read aloud or printed.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('')

export default function CheckIns() {
  const db = useDB()
  const [date, setDate] = useState(today())
  const [eventName, setEventName] = useState('Sunday Service')
  const [q, setQ] = useState('')

  const session = db.checkins.filter((c) => c.date === date && c.eventName === eventName)
  const checkedIn = new Set(session.map((c) => c.personId))
  const needle = q.trim().toLowerCase()
  const matches = db.people
    .filter((p) => p.status !== 'inactive' && !checkedIn.has(p.id))
    .filter((p) => !needle || `${fullName(p)} ${p.household}`.toLowerCase().includes(needle))
    .sort(byName)
    .slice(0, needle ? 30 : 12)

  const checkIn = (personId: string) => {
    const person = db.people.find((p) => p.id === personId)
    // A family shares one security code so a parent holds a single tag.
    const family = session.find((c) => {
      const other = db.people.find((p) => p.id === c.personId)
      return person?.household && other?.household === person.household
    })
    save('checkins', {
      id: uid(),
      eventName,
      date,
      personId,
      code: family?.code ?? newCode(),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      checkedOutAt: '',
    })
  }

  const names = [...new Set(['Sunday Service', ...db.checkins.map((c) => c.eventName), ...db.events.map((e) => e.title)])]
  const stillIn = session.filter((c) => !c.checkedOutAt).length

  return (
    <>
      <Header title="Check-Ins" sub="Check people in to a service or event, with a security code for pickup" />

      <div className="row" style={{ marginBottom: '1rem' }}>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
        <input
          className="grow"
          value={eventName}
          onChange={(e) => setEventName(e.target.value)}
          list="event-names"
          placeholder="Event name"
          aria-label="Event name"
        />
        <datalist id="event-names">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="spread">
            <h2 style={{ margin: 0 }}>Checked in ({session.length})</h2>
            <span className="muted small">{stillIn} still here</span>
          </div>
          {session.length === 0 ? (
            <Empty>No one checked in yet for this event.</Empty>
          ) : (
            <ul className="items" style={{ marginTop: '.5rem' }}>
              {[...session].reverse().map((c) => (
                <li key={c.id}>
                  <span className="code">{c.code}</span>
                  <div className="grow">
                    <strong>{fullName(db.people.find((p) => p.id === c.personId))}</strong>
                    <div className="muted small">
                      In {c.time}
                      {c.checkedOutAt && ` · Out ${c.checkedOutAt}`}
                    </div>
                  </div>
                  {c.checkedOutAt ? (
                    <span className="badge inactive">Checked out</span>
                  ) : (
                    <button
                      className="sm admin-only"
                      onClick={() =>
                        update((d) => {
                          const rec = d.checkins.find((x) => x.id === c.id)
                          if (rec) rec.checkedOutAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        })
                      }
                    >
                      Check out
                    </button>
                  )}
                  <button className="ghost sm danger admin-only" aria-label="Undo check-in" title="Undo check-in" onClick={() => remove('checkins', c.id)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2>Find a person</h2>
          <input placeholder="Search by name or household" value={q} onChange={(e) => setQ(e.target.value)} />
          {!eventName.trim() ? (
            <p className="notice" style={{ marginTop: '.75rem' }}>Enter an event name to start checking people in.</p>
          ) : matches.length === 0 ? (
            <Empty>{db.people.length ? 'No one left to check in matches.' : 'Add people first on the People page.'}</Empty>
          ) : (
            <ul className="items" style={{ marginTop: '.5rem' }}>
              {matches.map((p) => (
                <li key={p.id}>
                  <Avatar name={fullName(p)} />
                  <div className="grow">
                    {fullName(p)}
                    {p.household && <span className="muted small"> · {p.household}</span>}
                  </div>
                  <button className="primary sm admin-only" onClick={() => checkIn(p.id)}>
                    Check in
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  )
}
