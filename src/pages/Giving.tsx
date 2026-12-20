import { useState } from 'react'
import { remove, save, uid, update, useDB } from '../store'
import type { Donation } from '../types'
import { Empty, Field, Header, Modal, byName, downloadFile, fmtDate, formData, fullName, money, toast, today } from '../ui'

const METHODS = ['Cash', 'Check', 'Bank transfer', 'Mobile money', 'Card', 'Other']

export default function Giving() {
  const db = useDB()
  const thisYear = today().slice(0, 4)
  const years = [...new Set([thisYear, ...db.donations.map((d) => d.date.slice(0, 4))])].sort().reverse()
  const [year, setYear] = useState(thisYear)
  const [editing, setEditing] = useState<Donation | null>(null)
  const [managingFunds, setManagingFunds] = useState(false)
  const isNew = editing ? !db.donations.some((d) => d.id === editing.id) : false

  const fmt = (n: number) => money(n, db.currency)
  const fundName = (id: string) => db.funds.find((f) => f.id === id)?.name ?? 'Unknown fund'
  const donorName = (id: string) => (id ? fullName(db.people.find((p) => p.id === id)) : 'Anonymous')

  const list = db.donations.filter((d) => d.date.startsWith(year)).sort((a, b) => b.date.localeCompare(a.date))
  const total = list.reduce((s, d) => s + d.amount, 0)
  const sumBy = (key: 'fundId' | 'personId') => {
    const m = new Map<string, number>()
    for (const d of list) m.set(d[key], (m.get(d[key]) ?? 0) + d.amount)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  const byFund = sumBy('fundId')
  const byDonor = sumBy('personId')

  const exportCsv = () => {
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const rows = [
      ['Date', 'Donor', 'Fund', 'Amount', 'Method', 'Note'],
      ...list.map((d) => [d.date, donorName(d.personId), fundName(d.fundId), d.amount.toFixed(2), d.method, d.note]),
    ]
    downloadFile(`giving-${year}.csv`, rows.map((r) => r.map(cell).join(',')).join('\r\n'), 'text/csv')
  }

  return (
    <>
      <Header title="Giving" sub="Record donations and see totals by fund and donor">
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <button onClick={() => setManagingFunds(true)}>Funds</button>
        <button onClick={exportCsv} disabled={!list.length}>
          Export CSV
        </button>
        <button
          className="primary"
          onClick={() =>
            setEditing({ id: uid(), personId: '', fundId: db.funds[0]?.id ?? '', amount: 0, date: today(), method: 'Cash', note: '' })
          }
        >
          Record donation
        </button>
      </Header>

      <div className="grid" style={{ marginBottom: '1rem' }}>
        <div className="card">
          <div className="muted small">Total given in {year}</div>
          <div className="stat">{fmt(total)}</div>
          <div className="muted small">{list.length} donations</div>
        </div>
        {byFund.map(([id, sum]) => (
          <div className="card" key={id}>
            <div className="muted small">{fundName(id)}</div>
            <div className="stat">{fmt(sum)}</div>
          </div>
        ))}
      </div>

      <div className="two-col">
        <div className="card table-wrap">
          {list.length === 0 ? (
            <Empty>No donations recorded for {year}.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Donor</th>
                  <th>Fund</th>
                  <th>Method</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id} className="click" onClick={() => setEditing(d)}>
                    <td>{fmtDate(d.date, { month: 'short', day: 'numeric' })}</td>
                    <td>{donorName(d.personId)}</td>
                    <td>{fundName(d.fundId)}</td>
                    <td>{d.method}</td>
                    <td className="num">{fmt(d.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card table-wrap">
          <h2 style={{ padding: '1.1rem 1.25rem 0' }}>Donor totals, {year}</h2>
          {byDonor.length === 0 ? (
            <Empty>Nothing to total yet.</Empty>
          ) : (
            <table>
              <tbody>
                {byDonor.map(([id, sum]) => (
                  <tr key={id || 'anon'}>
                    <td>{donorName(id)}</td>
                    <td className="num">{fmt(sum)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {editing && (
        <Modal title={isNew ? 'Record donation' : 'Edit donation'} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              const amount = Math.round(Number(f.amount) * 100) / 100
              if (!(amount > 0)) return toast('Enter an amount greater than zero.')
              save('donations', { ...editing, ...f, amount })
              setYear(f.date.slice(0, 4))
              setEditing(null)
            }}
          >
            <Field label="Amount">
              <input name="amount" type="number" step="0.01" min="0" defaultValue={editing.amount || ''} required autoFocus />
            </Field>
            <Field label="Date">
              <input name="date" type="date" defaultValue={editing.date} required />
            </Field>
            <div className="full">
              <Field label="Donor">
                <select name="personId" defaultValue={editing.personId}>
                  <option value="">Anonymous / loose offering</option>
                  {[...db.people].sort(byName).map((p) => (
                    <option key={p.id} value={p.id}>
                      {fullName(p)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Fund">
              <select name="fundId" defaultValue={editing.fundId} required>
                {db.funds.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Method">
              <select name="method" defaultValue={editing.method}>
                {METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <div className="full">
              <Field label="Note">
                <input name="note" defaultValue={editing.note} />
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
                    if (confirm('Delete this donation record?')) {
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

      {managingFunds && (
        <Modal title="Funds" onClose={() => setManagingFunds(false)}>
          <ul className="items">
            {db.funds.map((f) => {
              const used = db.donations.some((d) => d.fundId === f.id)
              return (
                <li key={f.id}>
                  <div className="grow">{f.name}</div>
                  <button
                    className="ghost sm danger"
                    disabled={used || db.funds.length === 1}
                    title={used ? 'This fund has donations and cannot be deleted' : 'Delete fund'}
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
            <input className="grow" name="name" placeholder="New fund name" required />
            <button className="primary">Add fund</button>
          </form>
        </Modal>
      )}
    </>
  )
}
