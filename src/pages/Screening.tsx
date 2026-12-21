import { useEffect, useState } from 'react'
import { ScreeningAccess, useScreeningAccess, type Level } from './ScreeningAccess'
import { isAdminNow, useAuth } from '../auth'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { approval, approvalRemoved, matchesActivity, type Activity, consent, identity, toggleStep } from '../logic/screening'
import { useDB } from '../store'
import { byName, fullName, Modal } from '../ui'

type Progress = { steps: number; revision: string | null; dual:boolean; first_by:string | null; held: boolean; activity: Activity[] }


export default function Screening() {
  const auth = useAuth()
  return auth.status === 'member' && auth.role === 'admin' ? <Portal key={auth.userId} owner={auth.userId} /> : null
}

function Portal({ owner }: { owner:string }) {
  const { people } = useDB()
  const [open, setOpen] = useState(false)
  const [id, setId] = useState('')
  const [saving, setSaving] = useState(false)
  const { access, failed, reload, tick, busy, assign } = useScreeningAccess(owner, open)
  useEffect(() => {
    if (failed || access?.level === 'none') {
      setOpen(false)
      setId('')
    }
  }, [access?.level, failed])
  if (failed) return <button className="screen-entry" onClick={() => void reload()}>{t('Screening unavailable. Retry')}</button>
  if (!access || access.level === 'none') return null
  const person = people.find(p => p.id === id)
  return <>
    <button className="screen-entry" onClick={() => setOpen(true)}>
      {t('Member screening')} <span>{t('Admins only')} ›</span>
    </button>
    {open && <Modal title={t('Member screening')} onClose={() => { if (!saving) setOpen(false) }}>
      <div className="stack screening">
        <select aria-label={t('Choose a person')} value={person?.id ?? ''} disabled={saving || busy} onChange={e => setId(e.target.value)}>
          <option value="">{t('Choose a person')}</option>
          {[...people].sort(byName).map(p => <option key={p.id} value={p.id}>{fullName(p)} {p.email && '· ' + p.email}</option>)}
        </select>
        <small>{t('Only admins can see progress. Check records manually and verify possible matches. A name alone is insufficient.')}</small>
        {person && <Checklist owner={owner} level={access.level} tick={tick} name={fullName(person)} key={id} id={id} saving={saving} setSaving={setSaving} />}
        {access.level === 'manager' && <ScreeningAccess owner={owner} access={access} busy={busy || saving} assign={assign} />}
      </div>
    </Modal>}
  </>
}

function Checklist({ owner, level, tick, name, id, saving, setSaving }: { owner:string; level:Level; tick:number; name:string; id:string; saving:boolean; setSaving:(value:boolean) => void }) {
  const [row, setRow] = useState<Progress | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState(0)
  const [retry, setRetry] = useState(0)
  const readonly = level === 'view'
  const [notice, setNotice] = useState(false)
  const previous = row?.revision
  useEffect(() => {
    if (saving || error) return
    let current = true
    void supabase.rpc('screening_case', { person:id }).then(({ data, error }) => {
      if (!current || !isAdminNow()) return
      if (error || !data) {
        setRow(null)
        setError(t('Could not load progress.'))
        return
      }
      setError('')
      if (previous !== undefined && previous !== data.revision) setNotice(true)
      setRow({ ...data, steps:data.steps & consent ? data.steps : 0 })
    })
    return () => { current = false }
  }, [id, retry, tick, saving, level, error])

  async function change(flag: number | 'review' | 'dual' | 'cancel') {
    if (!row || saving || readonly || !isAdminNow()) return
    if (typeof flag === 'number' && toggleStep(row.steps, flag, row.held) === row.steps) return
    let prompt = ''
    if (flag === 'dual') prompt = row.dual ? t('Allow one admin to approve this person?') : t('Require two different admins for this person?')
    else if (flag === 'cancel') prompt = t('Cancel the pending first approval?')
    else if (flag === approval && row.dual && row.steps !== 255) prompt = row.first_by ?
      t('Record your second approval and finalize this checklist?') : t('Record the first approval and wait for a different admin?')
    else if (flag === consent && row.steps) prompt = t('Withdraw consent and reset all checks? Activity history and any review hold will remain.')
    else if (flag === 'review' && row.held) prompt = t('Resolve this review? Final approval will remain a separate decision.')
    else if (flag === approval && !(row.steps & approval)) prompt = t('Record final approval under your account?')
    else if (row.steps & approval) prompt = t('This change will remove final approval. Continue?')
    if (prompt && !window.confirm(name + '\n\n' + prompt)) return
    setNotice(false)
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('screening_case', {
        person:id, command:String(flag), expected:row.revision,
      })
      if (error?.code === '23505' || error?.message === 'Changed') {
        setError(t('This checklist has changed. Reload before editing.'))
        return
      }
      if (error || !data) throw Error()
      setRow(data)
    } catch {
      setError(t('Save could not be confirmed. Reload to see the latest checklist.'))
    } finally {
      setSaving(false)
    }
  }

  if (error) return <div role="alert">{error} <button onClick={() => { setError(''); setRow(null); setRetry(retry + 1) }}>{t('Reload checklist')}</button></div>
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
  const history = row.activity.filter(item => matchesActivity(item, filter))
  const timestamp = new Intl.DateTimeFormat(locale(), {
    dateStyle: 'medium', timeStyle: 'long',
  })
  function describe(event: Activity) {
    if (event.action === 'dual_on') return t('Two approvals required')
    if (event.action === 'dual_off') return t('Single approval enabled')
    if (event.action === 'first') return t('First approval recorded')
    if (event.action === 'second') return t('Second approval recorded. Checklist approved.')
    if (event.action === 'cancel') return t('First approval cancelled')
    if (approvalRemoved(event) && event.review) return t('Flagged for review. Final approval removed.')
    if (approvalRemoved(event) && !event.after) return t('Consent withdrawn. Checks reset and final approval removed.')
    if (event.after & approval) return t('Final approval recorded')
    if (event.review !== null) return event.review ? t('Flagged for review') : t('Review resolved')
    if (!event.after) return t('Consent withdrawn. Checks reset.')
    if (!(event.before & consent)) return t('Written consent received')
    const changes = checks.filter(([flag]) => flag !== approval && ((event.before ^ event.after) & flag))
      .map(([flag, label]) => event.after & flag ? t('Completed — {step}', { step: label }) : t('Reopened — {step}', { step: label }))
      .join(' · ')
    return approvalRemoved(event) ? [changes, t('Final approval removed')].filter(Boolean).join(' · ') : changes
  }
  const done = checks.filter(([flag]) => row.steps & flag).length
  return <div>
    {notice && <small role="status">{t('Updated by another administrator.')}</small>}
    {readonly && <small>{t('Read only')}</small>}
    <strong role="status">{saving ? t('Saving…') : t('{n} of 8 complete', { n:done })}</strong>
    <progress max={8} value={done} aria-label={t('Member screening')} />
    {level === 'manager' && <label className="screen-dual">
      <input type="checkbox" checked={row.dual} disabled={saving || !!row.first_by || row.steps === 255}
        onChange={() => void change('dual')} />{t('Require two admins for this person')}
    </label>}
    {row.dual && !row.first_by && level !== 'manager' && <small>{t('Two approvals required')}</small>}
    {row.first_by && <div className="screen-hold" role="status">
      {t('First approval recorded')} · {row.activity.find(a => a.action === 'first')?.email || row.first_by}
      <small>{t('Waiting for a different administrator.')}</small>
      {!readonly && (owner === row.first_by || level === 'manager') &&
        <button disabled={saving} onClick={() => void change('cancel')}>{t('Cancel first approval')}</button>}
    </div>}
    {!row.steps && <small>{t('Record written consent to begin.')}</small>}
    {row.held && <div className="screen-hold" role="status">
      {t('Review pending. Final approval is paused.')}
      {!readonly && !!row.steps && <button disabled={saving} onClick={() => void change('review')}>{t('Mark review resolved')}</button>}
    </div>}
    {checks.map(([flag, label, url]) => {
      const checked = !!(row.steps & flag)
      const enabled = !readonly && !(flag === approval && row.first_by === owner) && toggleStep(row.steps, flag, row.held) !== row.steps
      return <div className="screen-step" key={flag}>
        <label><input type="checkbox" checked={checked} disabled={saving || !enabled} onChange={() => void change(flag)} />{flag === approval && row.dual && !checked ? (row.first_by ? t('Second approval') : t('First approval')) : label}</label>
        {url && !!(row.steps & consent) && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label + ' ↗'}>{t('Open site')} ↗</a>}
      </div>
    })}
    {!readonly && !!row.steps && !row.held && <button disabled={saving} onClick={() => void change('review')}>{t('Flag for review')}</button>}
    <details className="screen-history">
      <summary>{t('Activity history')}</summary>
      {!row.activity.length && <small>{t('No changes recorded since tracking began.')}</small>}
      {!!row.activity.length && <select aria-label={t('Filter activity')} value={filter} onChange={e => setFilter(Number(e.target.value))}>
        <option value={0}>{t('All activity')}</option>
        <option value={-1}>{t('Review decisions')}</option>
        {checks.map(([flag, label]) => <option value={flag} key={flag}>{label}</option>)}
      </select>}
      {!!row.activity.length && !history.length && <small>{t('No matching changes since tracking began.')}</small>}
      {history.map((item, i) => <div key={item.at + i}>
        {describe(item)}{item.cancelled && ' · ' + t('First approval cancelled')}
        <small>{item.email || item.actor} · <time dateTime={item.at}>{timestamp.format(new Date(item.at))}</time></small>
      </div>)}
    </details>
    {!readonly && <small>{t('Changes save automatically. Approval does not change membership or account access.')}</small>}
  </div>
}
