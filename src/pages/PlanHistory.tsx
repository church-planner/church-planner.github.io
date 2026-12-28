import { useState } from 'react'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { useDB } from '../store'
import { fullName } from '../ui'

interface Change { at: string; by_name: string | null; action: string; person_id: string | null; role: string | null; detail: string | null }

/** For administrators: who assigned, removed or answered each role on this service, and who edited it. */
export default function PlanHistory({ planId }: { planId: string }) {
  const db = useDB()
  const [rows, setRows] = useState<Change[]>()
  const [failed, setFailed] = useState(false)
  async function load() {
    const { data, error } = await supabase.rpc('plan_history', { plan: planId })
    setFailed(!!error)
    if (!error) setRows((data ?? []) as Change[])
  }
  const who = (id: string | null) => fullName(db.people.find((p) => p.id === id))
  const parts: Record<string, string> = {
    title: t('the title'), date: t('the date'), time: t('the start time'), endTime: t('the end time'), callTime: t('the meeting time'),
    items: t('the order of service'), times: t('the rehearsal times'), series: t('the series'),
  }
  const line = (c: Change) => {
    const v = { name: who(c.person_id), role: c.role ?? '' }
    if (c.action === 'assigned') return t('assigned {name} to {role}', v)
    if (c.action === 'removed') return t('removed {name} from {role}', v)
    if (c.action === 'accepted') return t('{name} accepted {role}', v)
    if (c.action === 'declined') return t('{name} declined {role}', v)
    if (c.action === 'reset') return t('set {name} on {role} back to waiting', v)
    if (c.action === 'created') return t('created this service')
    if (c.action === 'deleted') return t('deleted this service')
    return t('changed {what}', { what: (c.detail ?? '').split(',').map((k) => parts[k] ?? k).join(', ') })
  }
  const when = (at: string) => new Date(at).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return (
    <details className="card no-print plan-history" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) void load() }}>
      <summary><span className="eyebrow">{t('Change history')}</span><small>{t('Who assigned roles and edited this service')}</small></summary>
      {failed && <p className="notice bad">{t('Could not load the history.')}</p>}
      {rows && !rows.length && <p className="muted">{t('No changes recorded yet. History starts from the day this was switched on.')}</p>}
      {rows?.map((c, i) => (
        <div className="history-row" key={i}>
          <time dateTime={c.at}>{when(c.at)}</time>
          <span><strong>{c.by_name || t('Automatic schedule')}</strong> {line(c)}</span>
        </div>
      ))}
    </details>
  )
}
