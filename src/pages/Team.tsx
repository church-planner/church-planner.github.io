import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../cloud'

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
          You have staff access. Only an administrator can approve or remove people.
        </p>
      ) : (
        <>
          <p className="muted small" style={{ marginTop: '.5rem' }}>
            Share the app's link with your staff. After they create an account they appear here as pending, and see
            nothing until you approve them.
          </p>
          {error && <p className="notice bad">{error}</p>}
          <ul className="items" style={{ marginTop: '.5rem' }}>
            {members.map((m) => (
              <li key={m.user_id}>
                <div className="grow">
                  {m.email} {m.user_id === me && <span className="muted small">(you)</span>}
                </div>
                <span className={`badge ${m.role === 'pending' ? 'pending' : ''}`}>{m.role}</span>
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
                        Make staff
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
