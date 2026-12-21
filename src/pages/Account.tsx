import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../cloud'
import { t } from '../i18n'
import { CodeInput, formData, toast } from '../ui'

interface Enrollment {
  id: string
  qr: string
  secret: string
}

/** Personal settings every signed-in person has: two-step verification. */
export default function Account() {
  const auth = useAuth()
  const [factorId, setFactorId] = useState<string | null>(null)
  const [enrolling, setEnrolling] = useState<Enrollment | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const userId = auth.status === 'member' ? auth.userId : ''

  const load = useCallback(async () => {
    if (!userId) return
    const { data: factors } = await supabase.auth.mfa.listFactors()
    setFactorId(factors?.totp[0]?.id ?? null)
  }, [userId])

  useEffect(() => {
    void load()
  }, [load])

  if (auth.status !== 'member') return null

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
    if (error) {
      setAttempt((n) => n + 1)
      return setError(t('That code did not match. Enter the newest code from your app.'))
    }
    setEnrolling(null)
    setError('')
    toast(t('Two-step verification is on.'))
    await load()
  }

  const turnOff = async () => {
    if (!factorId || !confirm(t('Turn off two-step verification? Your account will be protected by your password only.'))) return
    const { error } = await supabase.auth.mfa.unenroll({ factorId })
    if (error) return toast(error.message)
    await supabase.auth.refreshSession()
    toast(t('Two-step verification is off.'))
    await load()
  }

  return (
    <div className="card twostep">
      <span className="eyebrow">{t('My account')}</span>
      <div className="spread">
        <h2 style={{ margin: 0 }}>{t('Two-step verification')}</h2>
        <span className={factorId ? 'fact ok' : 'fact'}>{factorId ? t('On') : t('Off')}</span>
      </div>
      <p className="muted small">{t('Signed in as {email}', { email: auth.email })}</p>

      {factorId ? (
        <>
          <p className="twostep-lead">{t('You enter a 6-digit code from your authenticator app each time you sign in.')}</p>
          <button className="ghost sm danger" onClick={() => void turnOff()}>
            {t('Turn off')}
          </button>
        </>
      ) : enrolling ? (
        <form onSubmit={(e) => void confirmEnroll(formData(e).code)}>
          <ol className="wait-steps twostep-steps">
            <li className="now">
              <i aria-hidden="true">1</i>
              <div>
                <strong>{t('Get an authenticator app')}</strong>
                <span>{t('Google Authenticator, Microsoft Authenticator or Authy. All are free.')}</span>
              </div>
            </li>
            <li className="now">
              <i aria-hidden="true">2</i>
              <div>
                <strong>{t('Scan this code with the app')}</strong>
                <img className="qr" src={enrolling.qr} alt={t('QR code to scan with your authenticator app')} width={168} height={168} />
                <span>{t("Can't scan? Enter this key by hand:")}</span>
                <span className="twostep-key">
                  <span className="code">{enrolling.secret}</span>
                  <button
                    type="button"
                    className="sm"
                    onClick={() => void navigator.clipboard.writeText(enrolling.secret).then(() => toast(t('Key copied.')), () => toast(t('Could not copy. Select the key and copy it by hand.')))}
                  >
                    {t('Copy')}
                  </button>
                </span>
              </div>
            </li>
            <li className="now">
              <i aria-hidden="true">3</i>
              <div>
                <strong>{t('Type the 6 digits the app shows')}</strong>
                <CodeInput onComplete={(code) => void confirmEnroll(code)} disabled={busy} attempt={attempt} />
              </div>
            </li>
          </ol>
          {error && <p className="notice bad" role="alert">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy}>
              {t('Turn on')}
            </button>
            <button type="button" className="ghost" onClick={() => setEnrolling(null)}>
              {t('Cancel')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="twostep-lead">
            {t('Adds a 6-digit code from an app on your phone when you sign in, so a stolen password is not enough.')}
            {auth.role === 'admin' && <> <strong>{t('Recommended for admins.')}</strong></>}
          </p>
          {error && <p className="notice bad">{error}</p>}
          <button className="primary" disabled={busy} onClick={() => void startEnroll()}>
            {busy ? t('Preparing…') : t('Set up two-step verification')}
          </button>
          <p className="twostep-foot">{t('Takes about two minutes. You need your phone.')}</p>
        </>
      )}
    </div>
  )
}
