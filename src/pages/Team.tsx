import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { APP_URL, supabase } from '../cloud'
import { t } from '../i18n'
import { useDB } from '../store'
import { Avatar, formData, fullName } from '../ui'

interface Member {
  user_id: string
  email: string
  role: 'admin' | 'staff' | 'pending'
}

const ROLE_LABEL: Record<Member['role'], string> = { admin: 'Admin', staff: 'View only', pending: 'Pending' }

/** Admin-only list of everyone who has signed up, with approve / role / remove controls. */
export default function Team() {
  const auth = useAuth()
  const db = useDB()
  const [members, setMembers] = useState<Member[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [sending, setSending] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('members').select('user_id,email,role').order('created_at')
    if (error) setError(error.message)
    else {
      setError('')
      setMembers(data as Member[])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (auth.status !== 'member') return null
  const me = auth.userId

  const setRole = async (m: Member, role: Member['role']) => {
    const { error } = await supabase.from('members').update({ role }).eq('user_id', m.user_id)
    if (error) setError(error.message)
    await load()
  }
  const invite = async (email: string, form: HTMLFormElement) => {
    setSending(true)
    setError('')
    setNotice('')
    const { data, error } = await supabase.functions.invoke('invite-member', { body: { email, redirectTo: APP_URL } })
    if (error) {
      // The function explains failures in its JSON body; fall back to the generic message.
      const detail = await (error as { context?: Response }).context?.json().catch(() => null)
      setError(detail?.error ?? error.message)
    } else {
      const { status, emailed } = data as { status: string; emailed?: boolean }
      setNotice(
        status === 'invited' && emailed !== false
          ? t('Invitation emailed to {email}. They get access as soon as they open the link and set a password.', { email })
          : status === 'invited'
            ? t('{email} now has access, but the email could not be sent. Ask them to use "Forgot password?" on the sign-in page.', { email })
          : status === 'reinvited'
            ? emailed
              ? t('Invitation emailed to {email}. The link lets them choose a password and opens the app.', { email })
              : t('{email} now has access, but the email could not be sent. Ask them to use "Forgot password?" on the sign-in page.', { email })
          : status === 'approved'
            ? emailed
              ? t('{email} already has a login, so no invitation was needed. They now have access and we emailed them the sign-in link.', { email })
              : t('{email} already has a login and now has access. No email was sent: ask them to sign in with their password.', { email })
            : t('{email} already has access.', { email }),
      )
      form.reset()
    }
    setSending(false)
    await load()
  }
  const resetMfa = async (m: Member) => {
    if (!confirm(t('Remove two-step verification for {email}? They will sign in with their password only until they set it up again.', { email: m.email }))) return
    const { error } = await supabase.functions.invoke('invite-member', { body: { action: 'reset-mfa', userId: m.user_id } })
    if (error) {
      const detail = await (error as { context?: Response }).context?.json().catch(() => null)
      setError(detail?.error ?? error.message)
    } else setNotice(t('Two-step verification was reset for {email}.', { email: m.email }))
  }
  const removeMember = async (m: Member) => {
    if (!confirm(t('Remove {email}? They will lose access to all church data.', { email: m.email }))) return
    const { error } = await supabase.from('members').delete().eq('user_id', m.user_id)
    if (error) setError(error.message)
    await load()
  }

  const person = (m: Member) => db.people.find((p) => p.email.trim().toLowerCase() === m.email.trim().toLowerCase())
  const waiting = members.filter((m) => m.role === 'pending')
  const active = members.filter((m) => m.role !== 'pending').sort((x, y) => Number(y.role === 'admin') - Number(x.role === 'admin'))
  const admins = active.filter((m) => m.role === 'admin').length

  const row = (m: Member) => {
    const p = person(m)
    const mine = m.user_id === me
    return (
      <li key={m.user_id} className={m.role === 'pending' ? 'team-row waiting' : 'team-row'}>
        <Avatar name={p ? fullName(p) : m.email} photo={p?.photo} />
        <div className="grow team-who">
          <strong>
            {p ? fullName(p) : m.email} {mine && <em>{t('(you)')}</em>}
          </strong>
          {p ? <span>{m.email}</span> : <span className="team-hint">{t('Not in People yet, so they get no serving emails')}</span>}
        </div>
        {m.role === 'pending' ? (
          <span className="team-actions">
            <button className="primary sm" onClick={() => void setRole(m, 'staff')}>{t('Approve')}</button>
            <button className="ghost sm danger" onClick={() => void removeMember(m)}>{t('Remove')}</button>
          </span>
        ) : mine ? (
          <span className="fact you">{t(ROLE_LABEL[m.role])}</span>
        ) : (
          <span className="team-actions">
            <span className="seg small" role="group" aria-label={t('Access for {email}', { email: m.email })}>
              <button className={m.role === 'staff' ? 'on' : ''} aria-pressed={m.role === 'staff'} onClick={() => m.role !== 'staff' && void setRole(m, 'staff')}>{t('View only')}</button>
              <button className={m.role === 'admin' ? 'on' : ''} aria-pressed={m.role === 'admin'} onClick={() => m.role !== 'admin' && void setRole(m, 'admin')}>{t('Admin')}</button>
            </span>
            {/* The two rare actions stay one tap away, out of the row. */}
            <details className="team-more">
              <summary aria-label={t('More for {email}', { email: m.email })}>{t('More')}</summary>
              <span>
                <button className="sm" onClick={() => void resetMfa(m)}>{t('Reset 2-step')}</button>
                <button className="sm danger" onClick={() => void removeMember(m)}>{t('Remove')}</button>
              </span>
            </details>
          </span>
        )}
      </li>
    )
  }

  return (
    <div className="card team">
      <div className="spread">
        <div>
          <span className="eyebrow">{t('Who can sign in')}</span>
          <h2 style={{ margin: 0 }}>{t('Team access')}</h2>
        </div>
        <button className="sm" onClick={() => void load()}>
          {t('Refresh')}
        </button>
      </div>
      {auth.role !== 'admin' ? (
        <p className="muted small" style={{ marginTop: '.5rem' }}>
          {t('You have view-only access. Only an administrator can approve or remove people.')}
        </p>
      ) : (
        <>
          <div className="team-facts">
            <span className="fact">{t('{n} with access', { n: active.length })}</span>
            <span className="fact ok">{admins === 1 ? t('1 admin') : t('{n} admins', { n: admins })}</span>
            {waiting.length > 0 && <span className="fact wait">{t('{n} waiting for approval', { n: waiting.length })}</span>}
          </div>

          <form
            className="team-invite"
            onSubmit={(e) => {
              const form = e.currentTarget
              void invite(formData(e).email.trim().toLowerCase(), form)
            }}
          >
            <label className="label" htmlFor="invite-email">{t('Invite someone by email')}</label>
            <div className="row">
              <input id="invite-email" className="grow" name="email" type="email" placeholder={t('name@example.com')} required />
              <button className="primary" disabled={sending}>
                {sending ? t('Sending…') : t('Send invite')}
              </button>
            </div>
            <small>{t('They start as view only: they see everything and answer their own requests.')}</small>
          </form>
          {error && <p className="notice bad">{error}</p>}
          {notice && <p className="notice good">{notice}</p>}

          {waiting.length > 0 && (
            <>
              <h3 className="label team-label">{t('Waiting for approval')}</h3>
              <ul className="team-list">{waiting.map(row)}</ul>
            </>
          )}
          <h3 className="label team-label">{t('Has access')}</h3>
          <ul className="team-list">{active.map(row)}</ul>
          <p className="team-foot">{t('Admins can edit everything, including money and this page. Keep at least two, in case one is away.')}</p>
        </>
      )}
    </div>
  )
}
