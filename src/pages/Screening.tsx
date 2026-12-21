import { useEffect, useState } from 'react'
import { isAdminNow, useIsAdmin } from '../auth'
import { supabase } from '../cloud'
import { t } from '../i18n'
import { approval, consent, identity, toggleStep } from '../logic/screening'
import { useDB } from '../store'
import { byName, fullName, Modal } from '../ui'

type Progress = { steps: number; revision: string }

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
    void supabase.from('member_screenings').select('steps,revision').eq('person_id', id).maybeSingle()
      .then(({ data, error }) => {
        if (!current || !isAdminNow()) return
        if (error) setError(t('Could not load progress.'))
        else setRow(data ?? { steps: 0, revision: '' })
      })
    return () => { current = false }
  }, [id, retry])

  async function change(flag: number) {
    if (!row || saving || !isAdminNow()) return
    const steps = toggleStep(row.steps, flag)
    if (steps === row.steps) return
    setSaving(true)
    try {
      const table = supabase.from('member_screenings')
      const query = row.revision
        ? table.update({ steps, revision: crypto.randomUUID() }).eq('person_id', id).eq('revision', row.revision)
        : table.insert({ person_id: id, steps })
      const { data, error } = await query.select('steps,revision').single()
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
  const done = checks.filter(([flag]) => row.steps & flag).length
  return <div>
    <strong role="status">{saving ? t('Saving…') : t('{n} of 8 complete', { n:done })}</strong>
    <progress max={8} value={done} aria-label={t('Member screening')} />
    {checks.map(([flag, label, url]) => {
      const checked = !!(row.steps & flag)
      const enabled = checked || toggleStep(row.steps, flag) !== row.steps
      return <div className="screen-step" key={flag}>
        <label><input type="checkbox" checked={checked} disabled={saving || !enabled} onChange={() => void change(flag)} />{label}</label>
        {url && !!(row.steps & consent) && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label + ' ↗'}>{t('Open site')} ↗</a>}
      </div>
    })}
    <small>{t('Changes save automatically. Approval does not change membership or account access.')}</small>
  </div>
}
