import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { remove, save, uid, update, useDB } from '../store'
import type { Donation } from '../types'
import { Avatar, Empty, Field, Header, Modal, byName, downloadFile, fmtDate, formData, fullName, money, toast, today } from '../ui'

const METHODS = ['Cash', 'Mobile money', 'Bank transfer', 'Check', 'Card', 'Other']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Contributions (cotisations). Everyone can read them; only administrators record or change them. */
export default function Finance() {
  const db = useDB()
  const admin = useIsAdmin()
  const thisYear = today().slice(0, 4)
  const years = [...new Set([thisYear, ...db.donations.map((d) => d.date.slice(0, 4))])].sort().reverse()
  const [year, setYear] = useState(thisYear)
  const [month, setMonth] = useState(today().slice(5, 7))
  const [editing, setEditing] = useState<Donation | null>(null)
  const [managing, setManaging] = useState(false)
  const isNew = editing ? !db.donations.some((d) => d.id === editing.id) : false

  const fmt = (n: number) => money(n, db.currency)
  const categoryName = (id: string) => db.funds.find((f) => f.id === id)?.name ?? 'Unknown category'
  const memberName = (id: string) => (id ? fullName(db.people.find((p) => p.id === id)) : 'General income')

  const prefix = month ? `${year}-${month}` : year
  const period = month ? `${MONTHS[Number(month) - 1]} ${year}` : year
  const list = db.donations.filter((d) => d.date.startsWith(prefix)).sort((a, b) => b.date.localeCompare(a.date))
  const total = list.reduce((s, d) => s + d.amount, 0)
  const sumBy = (key: 'fundId' | 'personId') => {
    const m = new Map<string, number>()
    for (const d of list) m.set(d[key], (m.get(d[key]) ?? 0) + d.amount)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  const byCategory = sumBy('fundId')
  const byMember = sumBy('personId')
  const paid = new Set(list.map((d) => d.personId))
  const notYet = db.people.filter((p) => p.status === 'member' && !paid.has(p.id)).sort(byName)

  const record = (personId = '') =>
    setEditing({
      id: uid(),
      personId,
      fundId: db.funds[0]?.id ?? '',
      amount: 0,
      // Default to today when it falls inside the period being viewed, else the period's first day.
      date: today().startsWith(prefix) ? today() : `${year}-${month || '01'}-01`,
      method: 'Cash',
      note: '',
    })

  const exportCsv = () => {
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const rows = [
      ['Date', 'Member', 'Category', 'Amount', 'Method', 'Note'],
      ...list.map((d) => [d.date, memberName(d.personId), categoryName(d.fundId), d.amount.toFixed(2), d.method, d.note]),
    ]
    downloadFile(`finance-${prefix}.csv`, rows.map((r) => r.map(cell).join(',')).join('\r\n'), 'text/csv')
  }

  return (
    <>
      <Header title="Finance" sub={admin ? 'Log member contributions (cotisations). Everyone can view them; only administrators can change them.' : 'Member contributions (cotisations). Recorded by your administrators.'}>
        <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
          <option value="">Whole year</option>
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
        <button className="admin-only" onClick={() => setManaging(true)}>
          Categories
        </button>
        <button onClick={exportCsv} disabled={!list.length}>
          Export CSV
        </button>
        <button className="primary admin-only" onClick={() => record()}>
          Record contribution
        </button>
      </Header>

      <div className="grid" style={{ marginBottom: '1.1rem' }}>
        <div className="card stat-card tint">
          <div className="muted small">Collected in {period}</div>
          <div className="stat">{fmt(total)}</div>
          <div className="muted small">
            {list.length} {list.length === 1 ? 'contribution' : 'contributions'}
          </div>
        </div>
        {byCategory.map(([id, sum]) => (
          <div className="card stat-card" key={id}>
            <div className="muted small">{categoryName(id)}</div>
            <div className="stat">{fmt(sum)}</div>
          </div>
        ))}
      </div>

      <div className="two-col">
        <div className="card table-wrap">
          {list.length === 0 ? (
            <Empty>No contributions recorded for {period}.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Member</th>
                  <th>Category</th>
                  <th>Method</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id} className={admin ? 'click' : ''} onClick={() => admin && setEditing(d)}>
                    <td>{fmtDate(d.date, { month: 'short', day: 'numeric' })}</td>
                    <td>{memberName(d.personId)}</td>
                    <td>{categoryName(d.fundId)}</td>
                    <td>{d.method}</td>
                    <td className="num">{fmt(d.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="stack">
          <div className="card">
            <h2>Not yet contributed, {period}</h2>
            {notYet.length === 0 ? (
              <p className="muted">{db.people.length ? 'Every member has contributed.' : 'Add members in People first.'}</p>
            ) : (
              <ul className="items">
                {notYet.map((p) => (
                  <li key={p.id}>
                    <Avatar name={fullName(p)} />
                    <div className="grow">{fullName(p)}</div>
                    <button className="sm admin-only" onClick={() => record(p.id)}>
                      Record
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card table-wrap">
            <h2 style={{ padding: '1.1rem 1.25rem 0' }}>Member totals, {period}</h2>
            {byMember.length === 0 ? (
              <Empty>Nothing to total yet.</Empty>
            ) : (
              <table>
                <tbody>
                  {byMember.map(([id, sum]) => (
                    <tr key={id || 'general'}>
                      <td>{memberName(id)}</td>
                      <td className="num">{fmt(sum)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {editing && (
        <Modal title={isNew ? 'Record contribution' : 'Edit contribution'} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              const amount = Math.round(Number(f.amount) * 100) / 100
              if (!(amount > 0)) return toast('Enter an amount greater than zero.')
              save('donations', { ...editing, ...f, amount })
              setYear(f.date.slice(0, 4))
              if (month) setMonth(f.date.slice(5, 7))
              setEditing(null)
              toast('Contribution saved.')
            }}
          >
            <div className="full">
              <Field label="Member">
                <select name="personId" defaultValue={editing.personId} autoFocus={!editing.personId}>
                  <option value="">General income (not from one member)</option>
                  {[...db.people].sort(byName).map((p) => (
                    <option key={p.id} value={p.id}>
                      {fullName(p)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={`Amount (${db.currency})`}>
              <input name="amount" type="number" step="0.01" min="0" defaultValue={editing.amount || ''} required autoFocus={!!editing.personId} />
            </Field>
            <Field label="Date">
              <input name="date" type="date" defaultValue={editing.date} required />
            </Field>
            <Field label="Category">
              <select name="fundId" defaultValue={editing.fundId} required>
                {db.funds.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Paid by">
              <select name="method" defaultValue={editing.method}>
                {METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <div className="full">
              <Field label="Note">
                <input name="note" defaultValue={editing.note} placeholder="Optional, e.g. receipt number" />
              </Field>
            </div>
            <div className="form-actions">
              {isNew ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (confirm('Delete this contribution record?')) {
                      remove('donations', editing.id)
                      setEditing(null)
                    }
                  }}
                >
                  Delete
                </button>
              )}
              <button className="primary">Save</button>
            </div>
          </form>
        </Modal>
      )}

      {managing && (
        <Modal title="Categories" onClose={() => setManaging(false)}>
          <p className="muted small" style={{ marginBottom: '.6rem' }}>
            What a contribution is for, such as monthly dues, uniforms or a trip.
          </p>
          <ul className="items">
            {db.funds.map((f) => {
              const used = db.donations.some((d) => d.fundId === f.id)
              return (
                <li key={f.id}>
                  <div className="grow">{f.name}</div>
                  <button
                    className="ghost sm danger"
                    disabled={used || db.funds.length === 1}
                    title={used ? 'This category has contributions and cannot be deleted' : 'Delete category'}
                    onClick={() => update((d) => (d.funds = d.funds.filter((x) => x.id !== f.id)))}
                  >
                    {used ? 'In use' : 'Delete'}
                  </button>
                </li>
              )
            })}
          </ul>
          <form
            className="row"
            style={{ marginTop: '.75rem' }}
            onSubmit={(e) => {
              const f = formData(e)
              const form = e.currentTarget
              if (f.name.trim()) save('funds', { id: uid(), name: f.name.trim() })
              form.reset()
            }}
          >
            <input className="grow" name="name" placeholder="New category, e.g. Monthly dues" required />
            <button className="primary">Add category</button>
          </form>
        </Modal>
      )}
    </>
  )
}
