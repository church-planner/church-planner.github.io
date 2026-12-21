import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { isAdminNow } from '../auth'

export type Level = 'manager' | 'reviewer' | 'view' | 'none'
type Admin = { id:string; email:string; level:Level }
type Access = {
  level: Level
  admins: Admin[]
  changes: { email:string; actor:string; at:string; target:string; level:Level }[]
}

export function useScreeningAccess(owner: string, open: boolean) {
  const [access, setAccess] = useState<Access>()
  const [failed, setFailed] = useState(false)
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  const reload = useCallback(async (admin?:Admin, choice?:Level) => {
    if (!owner || !isAdminNow()) return
    const request = ++sequence.current
    const { data, error } = await supabase.rpc('screening_permissions', admin ?
      { target: admin.id, choice, expected: admin.level } : {})
    if (request !== sequence.current || !isAdminNow()) return
    setFailed(!!error || !data)
    setAccess(error ? undefined : data)
    setTick(v => v + 1)
  }, [owner])

  useEffect(() => {
    if (!owner) return
    void reload()
    const check = () => { if (!document.hidden) void reload() }
    // The signal carries no screening data. Reauthorize before showing changes.
    const channel = supabase.channel('screening-' + owner)
      .on('postgres_changes', { event:'UPDATE', schema:'public', table:'screening_signal' }, check)
      .subscribe(status => { if (status === 'SUBSCRIBED') check() })
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      sequence.current++
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      void supabase.removeChannel(channel)
    }
  }, [owner, reload])

  useEffect(() => {
    if (!open) return
    void reload()
    const timer = window.setInterval(() => { if (!document.hidden) void reload() }, 60000)
    return () => window.clearInterval(timer)
  }, [open, reload])

  async function assign(admin:Admin, choice:Level) {
    if (busy || !window.confirm(t('Change screening access for {email} to {level}?', { email:admin.email, level:label(choice) }))) return
    setBusy(true)
    try { await reload(admin, choice) } finally { setBusy(false) }
  }
  return { access, failed, reload, tick, busy, assign }
}

const levels: Level[] = ['manager','reviewer','view','none']
function label(level:Level) {
  return { manager:t('Screening manager'), reviewer:t('Reviewer'), view:t('Read only'), none:t('No screening access') }[level]
}

export function ScreeningAccess({ access, owner, busy, assign }: {
  access:Access; owner:string; busy:boolean; assign:(admin:Admin, level:Level) => void
}) {
  return <details className="screen-history">
    <summary>{t('Screening permissions')}</summary>
    <small>{t('Managers set permissions and approval rules. Reviewers can check and approve. These settings affect screening only.')}</small>
    {access.admins.map(admin => <div key={admin.id}>
      <label>{admin.email}
        <select value={admin.level} disabled={admin.id === owner || busy}
          onChange={e => assign(admin, e.target.value as Level)}>
          {levels.map(l => <option value={l} key={l}>{label(l)}</option>)}
        </select>
      </label>
    </div>)}
    {!!access.changes.length && <details>
      <summary>{t('Access history')}</summary>
      {access.changes.map((event,i) => <div key={i}>
        {access.admins.find(a => a.id === event.target)?.email || event.target} · {label(event.level)}
        <small>{event.email || event.actor} · {new Date(event.at).toLocaleString(locale())}</small>
      </div>)}
    </details>}
  </details>
}
