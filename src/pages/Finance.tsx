import { outsideChoir } from '../logic/roster'
import { CorrectionHistory } from './CorrectionHistory'
import { useState } from 'react'
import { useIsAdmin } from '../auth'
import { useCotisationTotals } from '../cotisations'
import { locale, t } from '../i18n'
import { applySheet, monthByMember, parseAmount } from '../logic/cotisations'
import { useSheetDraft, setSheetDraft, flushNow, unsavedPrivateCount, update, useDB, useSyncStatus } from '../store'
import { Avatar, Empty, Header, byName, downloadFile, fullName, money, toast, today } from '../ui'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Twelve small bars, one per month; tap one to open that month. */
function YearBars({ totals, month, onPick, fmt }: { totals: number[]; month: string; onPick: (mm: string) => void; fmt: (n: number) => string }) {
  const max = Math.max(...totals, 0)
  return (
    <div className={max > 0 ? 'year-bars' : 'year-bars flat'} role="group" aria-label={t('Month')}>
      {totals.map((v, i) => {
        const mm = String(i + 1).padStart(2, '0')
        return (
          <button key={mm} type="button" className={mm === month ? 'on' : ''} aria-pressed={mm === month} title={`${t(MONTHS[i])}: ${fmt(v)}`} onClick={() => onPick(mm)}>
            <span className="bar">
              <i style={{ height: max > 0 && v > 0 ? `${Math.max((v / max) * 100, 8)}%` : 0 }} />
            </span>
            <span className="m">{t(MONTHS[i]).slice(0, 3)}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * Cotisations. Administrators record and see every entry.
 * Members see only the collective total per month: the server never sends them anything else.
 */
export default function Finance() {
  return useIsAdmin() ? <AdminCotisations /> : <MemberTotals />
}

function MemberTotals() {
  const db = useDB()
  const { state, months, updatedAt, stale, refresh } = useCotisationTotals()
  const thisYear = today().slice(0, 4)
  const years = [...new Set([thisYear, ...[...months.keys()].map((m) => m.slice(0, 4))])].sort().reverse()
  const [year, setYear] = useState(thisYear)
  const [month, setMonth] = useState(today().slice(5, 7))
  const fmt = (n: number) => money(n, db.currency)
  const inYear = MONTHS.map((name, i) => ({ name, key: `${year}-${String(i + 1).padStart(2, '0')}` }))
  const yearTotal = inYear.reduce((s, m) => s + (months.get(m.key) ?? 0), 0)

  return (
    <>
      <Header title={t('Contributions')}>
        <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label={t('Month')}>
          {MONTHS.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, '0')}>
              {t(m)}
            </option>
          ))}
        </select>
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label={t('Year')}>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </Header>
      <div className="card total-card">
        <div className="label">
          {t(MONTHS[Number(month) - 1])} {year}
        </div>
        {state === 'loading' ? (
          <p className="muted">{t('Loading…')}</p>
        ) : state === 'error' ? (
          <p className="muted">{t('The total is not available right now. Please try again later.')}</p>
        ) : (
          <>
            <div className="big-total">{fmt(months.get(`${year}-${month}`) ?? 0)}</div>
            <div className="muted">{t('Total collected')}</div>
          </>
        )}
        {state === 'ready' && (
          <>
            <YearBars totals={inYear.map((m) => months.get(m.key) ?? 0)} month={month} onPick={setMonth} fmt={fmt} />
            <p style={{ marginTop: '.9rem' }}>
              {t('Total {year}', { year })}: <strong>{fmt(yearTotal)}</strong>
            </p>
          </>
        )}
        {state !== 'loading' && (
          <p className={stale ? 'notice' : 'muted small'} style={{ marginTop: '1rem' }}>
            {stale && `${t('Could not refresh. These totals may be out of date.')} `}
            {updatedAt && t('Updated {time}', { time: updatedAt.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) })}{' '}
            <button className="ghost sm" onClick={refresh}>
              {t('Refresh')}
            </button>
          </p>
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
  const draft = useSheetDraft()
  const thisYear = today().slice(0, 4)
  const [year, setYear] = useState(draft?.period.slice(0, 4) ?? thisYear)
  const [month, setMonth] = useState(draft?.period.slice(5) ?? today().slice(5, 7))
  const years = [...new Set([thisYear, year, ...db.donations.map((d) => d.date.slice(0, 4))])].sort().reverse()
  const [q, setQ] = useState('')
  const [missing, setMissing] = useState(false)
  // Keep formatting while typing (e.g. "20,") even if the amount hasn't changed.
  const [input, setInput] = useState<{ id: string; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [same, setSame] = useState('')
  const waiting = useSyncStatus() === 'offline' && unsavedPrivateCount() > 0
  const fmt = (n: number) => money(n, db.currency)

  const prefix = `${year}-${month}`
  const saved = monthByMember(db.donations, prefix)

  // Active choir members, plus anyone who already has an entry this month.
  const guests = outsideChoir(db.groups)
  const roster = db.people.filter((p) => (p.status === 'member' && !guests.has(p.id)) || saved.has(p.id)).sort(byName)
  const known = new Set(roster.map((p) => p.id))
  const other = [...saved.entries()].filter(([id]) => !known.has(id)).reduce((s, [, n]) => s + n, 0)

  const edit = (id: string, text: string) => {
    setInput({ id, text })
    const fields = { ...draft?.fields }
    const before = saved.get(id) ?? null
    if (parseAmount(text) === before) delete fields[id]
    else fields[id] = { text, before: fields[id] ? fields[id].before : before }
    setSheetDraft(Object.keys(fields).length ? { period: prefix, fields } : null)
  }
  /** Puts one amount in every box that is still empty. Nothing is saved until "Save changes". */
  const fillEmpty = (ids: string[]) => {
    const fields = { ...draft?.fields }
    for (const id of ids) fields[id] = { text: same.trim(), before: fields[id] ? fields[id].before : saved.get(id) ?? null }
    setInput(null)
    setSheetDraft({ period: prefix, fields })
    setSame('')
  }
  const discard = () => {
    setInput(null)
    setSheetDraft(null)
  }
  const stale = Object.entries(draft?.fields ?? {}).some(([id, field]) =>
    !known.has(id) || (saved.get(id) ?? null) !== field.before)
  const shown = (id: string) => input?.id === id ? input.text : draft?.fields[id]?.text ?? (saved.has(id) ? String(saved.get(id)) : '')
  const parse = parseAmount
  const changes = roster
    .map((p) => ({ p, before: saved.has(p.id) ? saved.get(p.id)! : null, after: parse(shown(p.id)) }))
    .filter((c) => c.before !== c.after)
  const invalid = changes.some((c) => Number.isNaN(c.after))
  const newTotal = other + roster.reduce((s, p) => s + (parse(shown(p.id)) || 0), 0)
  const contributed = roster.filter((p) => (parse(shown(p.id)) ?? 0) > 0).length
  const yearTotal = db.donations.filter((d) => d.date.startsWith(year)).reduce((s, d) => s + d.amount, 0)

  const perYear = new Map<string, number>()
  for (const d of db.donations) if (d.date.startsWith(year) && d.personId) perYear.set(d.personId, (perYear.get(d.personId) ?? 0) + d.amount)
  const symbol = fmt(0).replace(/[\d.,\s]/g, '') || '$'

  const needle = q.trim().toLowerCase()
  const notYet = roster.filter((p) => !((saved.get(p.id) ?? 0) > 0))
  const visible = (missing ? notYet : roster).filter((p) => !needle || fullName(p).toLowerCase().includes(needle))
  const empty = visible.filter((p) => shown(p.id).trim() === '')
  const byMonth = MONTHS.map((_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`
    return db.donations.filter((d) => d.date.startsWith(key)).reduce((s, d) => s + d.amount, 0)
  })

  const switchTo = (apply: () => void) => {
    if (draft && !confirm(t('You have unsaved amounts for this month. Discard them?'))) return
    discard()
    apply()
  }

  const saveAll = async () => {
    if (stale || invalid || !changes.length || saving) return
    const total = newTotal
    update((d) => {
      d.donations = applySheet(d.donations, prefix, changes.map((c) => ({ personId: c.p.id, amount: c.after })))
    })
    discard()
    // "Saved" is only said once the server has confirmed it.
    setSaving(true)
    const result = await flushNow()
    setSaving(false)
    toast(
      result === 'saved'
        ? t('Saved. {month} total: {total}', { month: t(MONTHS[Number(month) - 1]), total: fmt(total) })
        : result === 'conflict'
          ? t('Not everything was saved: someone else changed some of these amounts first. Check the sheet and enter your change again.')
          : t('Not saved yet. Keep this page open: your amounts will be sent automatically when the connection is back.'),
    )
  }

  const exportCsv = () => {
    // A leading = + - @ would be run as a formula by spreadsheet apps, so such text is prefixed with '.
    const cell = (v: string | number) => {
      const t = String(v)
      return `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`
    }
    const rows = [[t('Month'), t('Member'), t('Amount')], ...roster.map((p) => [prefix, fullName(p), saved.has(p.id) ? saved.get(p.id)!.toFixed(2) : ''])]
    if (other > 0) rows.push([prefix, t('Other entries'), other.toFixed(2)])
    rows.push([prefix, t('Total'),(other + roster.reduce((n, p) => n + (saved.get(p.id) ?? 0), 0)).toFixed(2)])
    downloadFile(`contributions-${prefix}.csv`, rows.map((r) => r.map(cell).join(',')).join('\r\n'), 'text/csv')
  }

  return (
    <>
      <Header title={t('Contributions')}>
        <select value={month} onChange={(e) => switchTo(() => setMonth(e.target.value))} aria-label={t('Month')}>
          {MONTHS.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, '0')}>
              {t(m)}
            </option>
          ))}
        </select>
        <select value={year} onChange={(e) => switchTo(() => setYear(e.target.value))} aria-label={t('Year')}>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <button className="export-dues" aria-label={t('Export')} title={t('Export')} onClick={exportCsv} disabled={!roster.length}>
          <span>{t('Export')}</span><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>
        </button>
      </Header>

      <CorrectionHistory key={prefix} month={prefix} fmt={fmt}/>
      <div className="card dues-top">
       <div className="sheet-summary">
        <div>
          <span className="eyebrow">
            {t(MONTHS[Number(month) - 1])} {year}
          </span>
          <div className="big-total">{fmt(newTotal)}</div>
          <small>{t('{n} amounts recorded',{n:saved.size})}</small>
          {changes.length > 0 && <div className="muted small">{t('after saving')}</div>}
        </div>
        <div className="muted" style={{ textAlign: 'right' }}>
          <div>
            <strong style={{ color: 'var(--ink)' }}>
              {t('{n} of {m}', { n: contributed, m: roster.length })}
            </strong>{' '}
            {t('contributed')}
          </div>
          <span className="staff-meter" aria-hidden="true" style={{ margin: '.35rem 0 .35rem auto' }}>
            {contributed > 0 && <i className="ok" style={{ flexGrow: contributed }} />}
            {roster.length - contributed > 0 && <i className="none" style={{ flexGrow: roster.length - contributed }} />}
          </span>
          <div className="small">
            {t('{year} so far: {total}', { year, total: fmt(yearTotal) })}
          </div>
        </div>
       </div>
        <YearBars totals={byMonth} month={month} onPick={(mm) => mm !== month && switchTo(() => setMonth(mm))} fmt={fmt} />
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        {roster.length === 0 ? (
          <Empty>
            {t('Add your choir members in')} <a href="#/people">{t('People')}</a>
            {t(' first.')}
          </Empty>
        ) : (
          <>
            <div className="row roster-tools">
              <div className="seg">
                <button className={missing ? '' : 'on'} onClick={() => setMissing(false)}>
                  {t('Everyone')} <span className="count quiet">{roster.length}</span>
                </button>
                <button className={missing ? 'on' : ''} onClick={() => setMissing(true)}>
                  {t('Not yet')} <span className="count quiet">{notYet.length}</span>
                </button>
              </div>
              {roster.length > 8 && <input type="search" className="grow" placeholder={t('Search members')} value={q} onChange={(e) => setQ(e.target.value)} />}
            </div>
            {empty.length > 1 && (
              <form
                className="fill-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if ((parse(same) ?? 0) > 0) fillEmpty(empty.map((p) => p.id))
                }}
              >
                <label htmlFor="same-amount">{t('Same amount for everyone')}</label>
                <span className="amount-box">
                  <i aria-hidden="true">{symbol}</i>
                  <input id="same-amount" className="amount" inputMode="decimal" placeholder="—" value={same} onChange={(e) => setSame(e.target.value)} />
                </span>
                <button className="sm" disabled={!((parse(same) ?? 0) > 0)}>
                  {t('Fill {n} empty', { n: empty.length })}
                </button>
              </form>
            )}
            {visible.length === 0 && <p className="muted" style={{ padding: '.6rem 0' }}>{missing && !needle ? t('Everyone has contributed this month.') : t('No matches.')}</p>}
            <ul className="items sheet">
              {visible.map((p) => {
                const value = parse(shown(p.id))
                const changed = changes.some((c) => c.p.id === p.id)
                return (
                  <li key={p.id} className={changed ? 'changed' : ''}>
                    <Avatar name={fullName(p)} photo={p.photo} />
                    <label className="grow dues-name" htmlFor={`amt-${p.id}`}>
                      {fullName(p)}
                      {(perYear.get(p.id) ?? 0) > 0 && <small>{t('{total} in {year}', { total: fmt(perYear.get(p.id)!), year })}</small>}
                    </label>
                    {(value ?? 0) > 0 && <span className="fact ok dues-paid">{t('Paid')}</span>}
                    <span className="amount-box">
                      <i aria-hidden="true">{symbol}</i>
                      <input
                        id={`amt-${p.id}`}
                        className={Number.isNaN(value) ? 'amount bad' : 'amount'}
                        inputMode="decimal"
                        enterKeyHint="next"
                        placeholder="—"
                        value={shown(p.id)}
                        onBlur={() => setInput(null)}
                        onChange={(e) => edit(p.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return
                          // Enter jumps to the next person, so a whole sheet can be typed without the mouse.
                          const boxes = [...document.querySelectorAll<HTMLInputElement>('.sheet input.amount')]
                          boxes[boxes.indexOf(e.currentTarget) + 1]?.focus()
                        }}
                        aria-invalid={Number.isNaN(value)}
                      />
                    </span>
                  </li>
                )
              })}
            </ul>
            {other > 0 && <p className="muted small" style={{ marginTop: '.6rem' }}>{t('Includes {amount} from earlier entries not tied to a current member.', { amount: fmt(other) })}</p>}
          </>
        )}
      </div>

      {waiting && !saving && (
        <p className="notice" role="status">
          {t('Offline — contributions not sent yet. Keep this page open.')}
        </p>
      )}
      {saving && changes.length === 0 && (
        <div className="save-bar">
          <span>{t('Saving…')}</span>
        </div>
      )}
      {(changes.length > 0 || stale) && (
        <div className="save-bar">
          <span>
            {stale ? t('Records changed. Note your edits, discard this draft and review the latest amounts.') : invalid
              ? t('Fix the amount marked in red')
              : changes.length === 1
                ? t('1 change · new total {total}', { total: fmt(newTotal) })
                : t('{n} changes · new total {total}', { n: changes.length, total: fmt(newTotal) })}
          </span>
          <button className="ghost" onClick={() => discard()}>
            {t('Discard')}
          </button>
          <button className="primary" disabled={invalid || stale} onClick={saveAll}>
            {t('Save changes')}
          </button>
        </div>
      )}
    </>
  )
}
