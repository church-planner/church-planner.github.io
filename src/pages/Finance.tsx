import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { useCotisationTotals } from '../cotisations'
import { update, useDB } from '../store'
import { Avatar, Empty, Header, byName, downloadFile, fullName, money, toast, today } from '../ui'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/**
 * Cotisations. Administrators record and see every entry.
 * Members see only the collective total per month: the server never sends them anything else.
 */
export default function Finance() {
  return useIsAdmin() ? <AdminCotisations /> : <MemberTotals />
}

function MemberTotals() {
  const db = useDB()
  const { state, months } = useCotisationTotals()
  const thisYear = today().slice(0, 4)
  const years = [...new Set([thisYear, ...[...months.keys()].map((m) => m.slice(0, 4))])].sort().reverse()
  const [year, setYear] = useState(thisYear)
  const [month, setMonth] = useState(today().slice(5, 7))
  const fmt = (n: number) => money(n, db.currency)
  const inYear = MONTHS.map((name, i) => ({ name, key: `${year}-${String(i + 1).padStart(2, '0')}` }))
  const yearTotal = inYear.reduce((s, m) => s + (months.get(m.key) ?? 0), 0)
  const others = inYear.filter((m) => m.key !== `${year}-${month}` && months.has(m.key)).reverse()

  return (
    <>
      <Header title="Cotisations">
        <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
          {MONTHS.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, '0')}>
              {m}
            </option>
          ))}
        </select>
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </Header>
      <div className="card total-card">
        <div className="label">
          {MONTHS[Number(month) - 1]} {year}
        </div>
        {state === 'loading' ? (
          <p className="muted">Loading…</p>
        ) : state === 'error' ? (
          <p className="muted">The total is not available right now. Please try again later.</p>
        ) : (
          <>
            <div className="big-total">{fmt(months.get(`${year}-${month}`) ?? 0)}</div>
            <div className="muted">Total collected</div>
          </>
        )}
        {state === 'ready' && (
          <ul className="items" style={{ marginTop: '1.2rem', textAlign: 'left' }}>
            {others.map((m) => (
              <li key={m.key}>
                <div className="grow">{m.name}</div>
                <span>{fmt(months.get(m.key) ?? 0)}</span>
              </li>
            ))}
            <li>
              <div className="grow">
                <strong>Total {year}</strong>
              </div>
              <strong>{fmt(yearTotal)}</strong>
            </li>
          </ul>
        )}
      </div>
    </>
  )
}

/**
 * One screen for a whole month: a row per choir member with a single amount box.
 * Empty box = nothing recorded. 0 = recorded as zero. Nothing is saved until "Save changes".
 */
function AdminCotisations() {
  const db = useDB()
  const thisYear = today().slice(0, 4)
  const years = [...new Set([thisYear, ...db.donations.map((d) => d.date.slice(0, 4))])].sort().reverse()
  const [year, setYear] = useState(thisYear)
  const [month, setMonth] = useState(today().slice(5, 7))
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState<Record<string, string>>({})
  const fmt = (n: number) => money(n, db.currency)

  const prefix = `${year}-${month}`
  const entries = db.donations.filter((d) => d.date.startsWith(prefix))
  const saved = new Map<string, number>()
  for (const d of entries) saved.set(d.personId, (saved.get(d.personId) ?? 0) + d.amount)

  // Active choir members, plus anyone who already has an entry this month.
  const roster = db.people.filter((p) => p.status === 'member' || saved.has(p.id)).sort(byName)
  const known = new Set(roster.map((p) => p.id))
  const other = [...saved.entries()].filter(([id]) => !known.has(id)).reduce((s, [, n]) => s + n, 0)

  const shown = (id: string) => draft[id] ?? (saved.has(id) ? String(saved.get(id)) : '')
  /** null = empty box, NaN = not a valid amount. */
  const parse = (text: string) => (text.trim() === '' ? null : /^\d+([.,]\d{1,2})?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN)
  const changes = roster
    .map((p) => ({ p, before: saved.has(p.id) ? saved.get(p.id)! : null, after: parse(shown(p.id)) }))
    .filter((c) => c.before !== c.after)
  const invalid = changes.some((c) => Number.isNaN(c.after))
  const newTotal = other + roster.reduce((s, p) => s + (parse(shown(p.id)) || 0), 0)
  const contributed = roster.filter((p) => (parse(shown(p.id)) ?? 0) > 0).length
  const yearTotal = db.donations.filter((d) => d.date.startsWith(year)).reduce((s, d) => s + d.amount, 0)

  const needle = q.trim().toLowerCase()
  const visible = roster.filter((p) => !needle || fullName(p).toLowerCase().includes(needle))

  const switchTo = (apply: () => void) => {
    if (changes.length && !confirm('You have unsaved amounts for this month. Discard them?')) return
    setDraft({})
    apply()
  }

  const saveAll = () => {
    if (invalid || !changes.length) return
    update((d) => {
      for (const { p, after } of changes) {
        const mine = d.donations.filter((x) => x.personId === p.id && x.date.startsWith(prefix))
        // One entry per member per month: keep the first, drop any extras.
        d.donations = d.donations.filter((x) => !mine.slice(after === null ? 0 : 1).includes(x))
        if (after === null) continue
        if (mine[0]) mine[0].amount = after as number
        // A fixed id per member and month means a retried save can never count twice.
        else d.donations.push({ id: `cot-${prefix}-${p.id}`, personId: p.id, fundId: '', amount: after as number, date: `${prefix}-01`, method: '', note: '' })
      }
    })
    setDraft({})
    toast(`Saved. ${MONTHS[Number(month) - 1]} total: ${fmt(newTotal)}`)
  }

  const exportCsv = () => {
    // A leading = + - @ would be run as a formula by spreadsheet apps, so such text is prefixed with '.
    const cell = (v: string | number) => {
      const t = String(v)
      return `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`
    }
    const rows = [['Month', 'Member', 'Amount'], ...roster.map((p) => [prefix, fullName(p), saved.has(p.id) ? saved.get(p.id)!.toFixed(2) : ''])]
    downloadFile(`cotisations-${prefix}.csv`, rows.map((r) => r.map(cell).join(',')).join('\r\n'), 'text/csv')
  }

  return (
    <>
      <Header title="Cotisations">
        <select value={month} onChange={(e) => switchTo(() => setMonth(e.target.value))} aria-label="Month">
          {MONTHS.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, '0')}>
              {m}
            </option>
          ))}
        </select>
        <select value={year} onChange={(e) => switchTo(() => setYear(e.target.value))} aria-label="Year">
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <button onClick={exportCsv} disabled={!roster.length}>
          Export
        </button>
      </Header>

      <div className="card sheet-summary">
        <div>
          <div className="label">
            {MONTHS[Number(month) - 1]} {year}
          </div>
          <div className="big-total">{fmt(newTotal)}</div>
          {changes.length > 0 && <div className="muted small">after saving</div>}
        </div>
        <div className="muted" style={{ textAlign: 'right' }}>
          <div>
            <strong style={{ color: 'var(--ink)' }}>
              {contributed} of {roster.length}
            </strong>{' '}
            contributed
          </div>
          <div className="small">
            {year} so far: {fmt(yearTotal)}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        {roster.length === 0 ? (
          <Empty>
            Add your choir members in <a href="#/people">People</a> first.
          </Empty>
        ) : (
          <>
            {roster.length > 8 && <input placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: '.6rem' }} />}
            <ul className="items sheet">
              {visible.map((p) => {
                const value = parse(shown(p.id))
                const changed = changes.some((c) => c.p.id === p.id)
                return (
                  <li key={p.id} className={changed ? 'changed' : ''}>
                    <Avatar name={fullName(p)} />
                    <label className="grow" htmlFor={`amt-${p.id}`}>
                      {fullName(p)}
                    </label>
                    <span className="sheet-mark" aria-hidden="true">
                      {value !== null && !Number.isNaN(value) ? '✓' : '—'}
                    </span>
                    <input
                      id={`amt-${p.id}`}
                      className={Number.isNaN(value) ? 'amount bad' : 'amount'}
                      inputMode="decimal"
                      placeholder="—"
                      value={shown(p.id)}
                      onChange={(e) => setDraft({ ...draft, [p.id]: e.target.value })}
                      aria-invalid={Number.isNaN(value)}
                    />
                  </li>
                )
              })}
            </ul>
            {other > 0 && <p className="muted small" style={{ marginTop: '.6rem' }}>Includes {fmt(other)} from earlier entries not tied to a current member.</p>}
          </>
        )}
      </div>

      {changes.length > 0 && (
        <div className="save-bar">
          <span>
            {invalid ? 'Fix the amount marked in red' : `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} · new total ${fmt(newTotal)}`}
          </span>
          <button className="ghost" onClick={() => setDraft({})}>
            Discard
          </button>
          <button className="primary" disabled={invalid} onClick={saveAll}>
            Save changes
          </button>
        </div>
      )}
    </>
  )
}
