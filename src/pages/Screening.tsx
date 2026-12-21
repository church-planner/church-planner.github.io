import { useEffect, useState } from 'react'
import { isAdminNow, useIsAdmin } from '../auth'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { approval, consent, identity, reviewChange, toggleStep } from '../logic/screening'
import { useDB } from '../store'
import { byName, fullName, Modal } from '../ui'

type Activity = { actor: string; email: string | null; at: string; before: number; after: number; review: boolean | null }
type Progress = { steps: number; revision: string; held: boolean; activity: Activity[] }
const columns = 'steps,revision,held,activity'

export default function Screening() {
  const admin = useIsAdmin()
  const { people } = useDB()
  const [open, setOpen] = useState(false)
  const [id, setId] = useState('')
  const [saving, setSaving] = useState(false)
  if (!admin) return null
  const person = people.find(p => p.id === id)
  return <>
    <button className="screen-entry" onClick={() => setOpen(true)}>
      {t('Member screening')} <span>{t('Admins only')} ›</span>
    </button>
    {open && <Modal title={t('Member screening')} onClose={() => { if (!saving) setOpen(false) }}>
      <div className="stack screening">
        <select aria-label={t('Choose a person')} value={person?.id ?? ''} disabled={saving} onChange={e => setId(e.target.value)}>
          <option value="">{t('Choose a person')}</option>
          {[...people].sort(byName).map(p => <option key={p.id} value={p.id}>{fullName(p)} {p.email && '· ' + p.email}</option>)}
        </select>
        <small>{t('Only admins can see progress. Check records manually and verify possible matches. A name alone is insufficient.')}</small>
        {person && <Checklist key={id} id={id} saving={saving} setSaving={setSaving} />}
      </div>
    </Modal>}
  </>
}

function Checklist({ id, saving, setSaving }: { id:string; saving:boolean; setSaving:(value:boolean) => void }) {
  const [row, setRow] = useState<Progress | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let current = true
    setError('')
    setRow(null)
    void supabase.from('member_screenings').select(columns).eq('person_id', id).maybeSingle()
      .then(({ data, error }) => {
        if (!current || !isAdminNow()) return
        if (error) setError(t('Could not load progress.'))
        else setRow(data ? { ...data, steps: data.steps & consent ? data.steps : 0 }
          : { steps: 0, revision: '', held: false, activity: [] })
      })
    return () => { current = false }
  }, [id, retry])

  async function change(flag: number | 'review') {
    if (!row || saving || !isAdminNow()) return
    if (flag === consent && row.steps && !window.confirm(t('Withdraw consent and reset all checks? Activity history and any review hold will remain.'))) return
    const patch = flag === 'review' ? reviewChange(row.steps, row.held)
      : { steps: toggleStep(row.steps, flag, row.held), held: row.held }
    if (patch.steps === row.steps && patch.held === row.held) return
    setSaving(true)
    try {
      const table = supabase.from('member_screenings')
      const query = row.revision
        ? table.update(patch).eq('person_id', id).eq('revision', row.revision)
        : table.insert({ person_id: id, steps: patch.steps })
      const { data, error } = await query.select(columns).single()
      if (error || !data) throw Error()
      setRow(data)
    } catch {
      setError(t('Save could not be confirmed. Reload to see the latest checklist.'))
    } finally {
      setSaving(false)
    }
  }

  if (error) return <div role="alert">{error} <button onClick={() => setRetry(retry + 1)}>{t('Reload checklist')}</button></div>
  if (!row) return <div role="status">{t('Loading…')}</div>
  const checks: [number, string, string?][] = [
    [consent, t('Written consent received')],
    [identity, t('Identity verified')],
    [4, t('Arizona court records'), 'https://apps.azcourts.gov/publicaccess/'],
    [8, t('Maricopa County criminal court'), 'https://www.superiorcourt.maricopa.gov/docket/criminalcourtcases/casesearch.asp'],
    [16, t('National sex offender registry'), 'https://www.nsopw.gov/'],
    [32, t('References checked')],
    [64, t('Leadership interview completed')],
    [approval, t('Final approval')],
  ]
  function describe(event: Activity) {
    if (event.review !== null) return event.review ? t('Flagged for review') : t('Review resolved')
    if (!event.after) return t('Consent withdrawn. Checks reset.')
    if (!(event.before & consent)) return t('Written consent received')
    return checks.filter(([flag]) => (event.before ^ event.after) & flag)
      .map(([flag, label]) => event.after & flag ? t('Completed — {step}', { step: label }) : t('Reopened — {step}', { step: label }))
      .join(' · ')
  }
  const done = checks.filter(([flag]) => row.steps & flag).length
  return <div>
    <strong role="status">{saving ? t('Saving…') : t('{n} of 8 complete', { n:done })}</strong>
    <progress max={8} value={done} aria-label={t('Member screening')} />
    {!row.steps && <small>{t('Record written consent to begin.')}</small>}
    {row.held && <div className="screen-hold" role="status">
      {t('Review pending. Final approval is paused.')}
      {!!row.steps && <button disabled={saving} onClick={() => void change('review')}>{t('Mark review resolved')}</button>}
    </div>}
    {checks.map(([flag, label, url]) => {
      const checked = !!(row.steps & flag)
      const enabled = toggleStep(row.steps, flag, row.held) !== row.steps
      return <div className="screen-step" key={flag}>
        <label><input type="checkbox" checked={checked} disabled={saving || !enabled} onChange={() => void change(flag)} />{label}</label>
        {url && !!(row.steps & consent) && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label + ' ↗'}>{t('Open site')} ↗</a>}
      </div>
    })}
    {!!row.steps && !row.held && <button disabled={saving} onClick={() => void change('review')}>{t('Flag for review')}</button>}
    <details className="screen-history">
      <summary>{t('Activity history')}</summary>
      {!row.activity.length && <small>{t('No changes recorded since tracking began.')}</small>}
      {row.activity.map((item, i) => <div key={item.at + i}>
        {describe(item)}
        <small>{item.email || item.actor} · {new Date(item.at).toLocaleString(locale())}</small>
      </div>)}
    </details>
    <small>{t('Changes save automatically. Approval does not change membership or account access.')}</small>
  </div>
}
