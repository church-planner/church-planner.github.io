import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { APP_URL, supabase } from '../cloud'
import { t } from '../i18n'
import { formData } from '../ui'

interface Member {
  user_id: string
  email: string
  role: 'admin' | 'staff' | 'pending'
}

const ROLE_LABEL: Record<Member['role'], string> = { admin: 'Admin', staff: 'View only', pending: 'Pending' }

/** Admin-only list of everyone who has signed up, with approve / role / remove controls. */
export default function Team() {
  const auth = useAuth()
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
        status === 'invited'
          ? t('Invitation emailed to {email}. They get access as soon as they open the link and set a password.', { email })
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

  return (
    <div className="card">
      <div className="spread">
        <h2 style={{ margin: 0 }}>{t('Team access')}</h2>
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
          <p className="muted small" style={{ marginTop: '.5rem' }}>
            {t('Invited people can view everything. Make someone an admin to let them edit.')}
          </p>
          <form
            className="row"
            style={{ margin: '.75rem 0' }}
            onSubmit={(e) => {
              const form = e.currentTarget
              void invite(formData(e).email.trim().toLowerCase(), form)
            }}
          >
            <input className="grow" name="email" type="email" placeholder={t('name@example.com')} aria-label={t('Email to invite')} required />
            <button className="primary" disabled={sending}>
              {sending ? t('Sending…') : t('Send invite')}
            </button>
          </form>
          {error && <p className="notice bad">{error}</p>}
          {notice && <p className="notice good">{notice}</p>}
          <ul className="items" style={{ marginTop: '.5rem' }}>
            {members.map((m) => (
              <li key={m.user_id} className="wrap">
                <div className="grow member-email">
                  {m.email} {m.user_id === me && <span className="muted small">{t('(you)')}</span>}
                </div>
                <span className={`badge ${m.role === 'pending' ? 'pending' : ''}`}>{t(ROLE_LABEL[m.role] ?? m.role)}</span>
                {m.user_id !== me && (
                  <>
                    {m.role === 'pending' && (
                      <button className="primary sm" onClick={() => void setRole(m, 'staff')}>
                        {t('Approve')}
                      </button>
                    )}
                    {m.role === 'staff' && (
                      <button className="sm" onClick={() => void setRole(m, 'admin')}>
                        {t('Make admin')}
                      </button>
                    )}
                    {m.role === 'admin' && (
                      <button className="sm" onClick={() => void setRole(m, 'staff')}>
                        {t('Make view only')}
                      </button>
                    )}
                    {m.role !== 'pending' && (
                      <button className="ghost sm" onClick={() => void resetMfa(m)}>
                        {t('Reset 2-step')}
                      </button>
                    )}
                    <button className="ghost sm danger" onClick={() => void removeMember(m)}>
                      {t('Remove')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
