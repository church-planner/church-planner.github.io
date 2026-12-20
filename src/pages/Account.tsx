import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../cloud'
import { Field, formData, toast } from '../ui'

interface Enrollment {
  id: string
  qr: string
  secret: string
}

/** Personal settings every signed-in person has: sign-in phone number and two-step verification. */
export default function Account() {
  const auth = useAuth()
  const [phone, setPhone] = useState('')
  const [factorId, setFactorId] = useState<string | null>(null)
  const [enrolling, setEnrolling] = useState<Enrollment | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const userId = auth.status === 'member' ? auth.userId : ''

  const load = useCallback(async () => {
    if (!userId) return
    const [{ data: member }, { data: factors }] = await Promise.all([
      supabase.from('members').select('phone').eq('user_id', userId).maybeSingle(),
      supabase.auth.mfa.listFactors(),
    ])
    setPhone((member?.phone as string | null) ?? '')
    setFactorId(factors?.totp[0]?.id ?? null)
  }, [userId])

  useEffect(() => {
    void load()
  }, [load])

  if (auth.status !== 'member') return null

  const savePhone = async (value: string) => {
    const { data, error } = await supabase.rpc('set_my_phone', { new_phone: value })
    if (error) return toast(error.message)
    setPhone((data as string | null) ?? '')
    toast(data ? 'Phone number saved. You can now sign in with it.' : 'Phone number removed.')
  }

  const startEnroll = async () => {
    setBusy(true)
    setError('')
    // Clear any half-finished setup from an earlier attempt.
    const { data: existing } = await supabase.auth.mfa.listFactors()
    for (const f of existing?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id })
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${Date.now()}` })
    setBusy(false)
    if (error) return setError(error.message)
    setEnrolling({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
  }

  const confirmEnroll = async (code: string) => {
    if (!enrolling) return
    setBusy(true)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolling.id, code: code.replace(/\s/g, '') })
    setBusy(false)
    if (error) return setError('That code did not match. Enter the newest code from your app.')
    setEnrolling(null)
    setError('')
    toast('Two-step verification is on.')
    await load()
  }

  const turnOff = async () => {
    if (!factorId || !confirm('Turn off two-step verification? Your account will be protected by your password only.')) return
    const { error } = await supabase.auth.mfa.unenroll({ factorId })
    if (error) return toast(error.message)
    await supabase.auth.refreshSession()
    toast('Two-step verification is off.')
    await load()
  }

  return (
    <div className="card">
      <h2>My account</h2>
      <p className="muted small">Signed in as {auth.email}</p>

      <h3 style={{ marginTop: '1.1rem' }}>Sign in with your phone number</h3>
      <p className="muted small">
        Add your number to sign in with either your email or your phone, using the same password. Include the country
        code and type it the same way each time.
      </p>
      <form className="row" style={{ marginTop: '.5rem' }} onSubmit={(e) => void savePhone(formData(e).phone)}>
        <input className="grow" name="phone" type="tel" inputMode="tel" defaultValue={phone} key={phone} placeholder="+250 788 123 456" aria-label="Phone number" />
        <button>Save number</button>
      </form>

      <h3 style={{ marginTop: '1.4rem' }}>Two-step verification</h3>
      {factorId ? (
        <>
          <p className="notice good">On. You are asked for a 6-digit code from your authenticator app each time you sign in.</p>
          <button className="danger" style={{ marginTop: '.6rem' }} onClick={() => void turnOff()}>
            Turn off
          </button>
        </>
      ) : enrolling ? (
        <form className="stack" style={{ gap: '.7rem', marginTop: '.5rem' }} onSubmit={(e) => void confirmEnroll(formData(e).code)}>
          <p className="small">
            1. Open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy) and scan this code.
          </p>
          <img className="qr" src={enrolling.qr} alt="QR code to scan with your authenticator app" width={180} height={180} />
          <p className="muted small">
            Can't scan? Enter this key by hand: <span className="code">{enrolling.secret}</span>
          </p>
          <Field label="2. Enter the 6-digit code the app shows">
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus />
          </Field>
          {error && <p className="notice bad">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy}>
              Turn on
            </button>
            <button type="button" onClick={() => setEnrolling(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="muted small">
            Adds a second check when you sign in: a 6-digit code from an authenticator app on your phone. Strongly
            recommended for administrators.
          </p>
          {error && <p className="notice bad">{error}</p>}
          <button className="primary" style={{ marginTop: '.6rem' }} disabled={busy} onClick={() => void startEnroll()}>
            Set up two-step verification
          </button>
        </>
      )}
    </div>
  )
}
