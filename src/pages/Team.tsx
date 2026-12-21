import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { APP_URL, supabase } from '../cloud'
import { formData } from '../ui'

interface Member {
  user_id: string
  email: string
  role: 'admin' | 'staff' | 'pending'
}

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
      const status = (data as { status: string }).status
      setNotice(
        status === 'invited'
          ? `Invitation emailed to ${email}. They get access as soon as they open the link and set a password.`
          : status === 'approved'
            ? `${email} already had an account and is now approved.`
            : `${email} already has access.`,
      )
      form.reset()
    }
    setSending(false)
    await load()
  }
  const resetMfa = async (m: Member) => {
    if (!confirm(`Remove two-step verification for ${m.email}? They will sign in with their password only until they set it up again.`)) return
    const { error } = await supabase.functions.invoke('invite-member', { body: { action: 'reset-mfa', userId: m.user_id } })
    if (error) {
      const detail = await (error as { context?: Response }).context?.json().catch(() => null)
      setError(detail?.error ?? error.message)
    } else setNotice(`Two-step verification was reset for ${m.email}.`)
  }
  const removeMember = async (m: Member) => {
    if (!confirm(`Remove ${m.email}? They will lose access to all church data.`)) return
    const { error } = await supabase.from('members').delete().eq('user_id', m.user_id)
    if (error) setError(error.message)
    await load()
  }

  return (
    <div className="card">
      <div className="spread">
        <h2 style={{ margin: 0 }}>Team access</h2>
        <button className="sm" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {auth.role !== 'admin' ? (
        <p className="muted small" style={{ marginTop: '.5rem' }}>
          You have view-only access. Only an administrator can approve or remove people.
        </p>
      ) : (
        <>
          <p className="muted small" style={{ marginTop: '.5rem' }}>
            Invite someone by email and they get view-only access as soon as they open the link. Make someone an admin
            to let them edit, record finance and change settings. Anyone who creates an account on their own appears here
            as pending, and sees nothing until you approve them.
          </p>
          <form
            className="row"
            style={{ margin: '.75rem 0' }}
            onSubmit={(e) => {
              const form = e.currentTarget
              void invite(formData(e).email.trim().toLowerCase(), form)
            }}
          >
            <input className="grow" name="email" type="email" placeholder="name@example.com" aria-label="Email to invite" required />
            <button className="primary" disabled={sending}>
              {sending ? 'Sending…' : 'Send invite'}
            </button>
          </form>
          {error && <p className="notice bad">{error}</p>}
          {notice && <p className="notice good">{notice}</p>}
          <ul className="items" style={{ marginTop: '.5rem' }}>
            {members.map((m) => (
              <li key={m.user_id}>
                <div className="grow">
                  {m.email} {m.user_id === me && <span className="muted small">(you)</span>}
                </div>
                <span className={`badge ${m.role === 'pending' ? 'pending' : ''}`}>{m.role === 'staff' ? 'View only' : m.role}</span>
                {m.user_id !== me && (
                  <>
                    {m.role === 'pending' && (
                      <button className="primary sm" onClick={() => void setRole(m, 'staff')}>
                        Approve
                      </button>
                    )}
                    {m.role === 'staff' && (
                      <button className="sm" onClick={() => void setRole(m, 'admin')}>
                        Make admin
                      </button>
                    )}
                    {m.role === 'admin' && (
                      <button className="sm" onClick={() => void setRole(m, 'staff')}>
                        Make view only
                      </button>
                    )}
                    {m.role !== 'pending' && (
                      <button className="ghost sm" onClick={() => void resetMfa(m)}>
                        Reset 2-step
                      </button>
                    )}
                    <button className="ghost sm danger" onClick={() => void removeMember(m)}>
                      Remove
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
