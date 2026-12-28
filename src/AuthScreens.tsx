import { ChoirMark } from './icons'
import { Slides } from './Slides'
import { useEffect, useState, type ReactNode } from 'react'
import { expectNewPassword, recheck, signOut } from './auth'
import { APP_URL, linkError, supabase } from './cloud'
import { locale, t } from './i18n'
import { CodeInput, Field, LangSwitch, formData } from './ui'

export function Shell({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  const church = localStorage.getItem('cp-church-name') || 'Church Planner'
  return (
    <div className="auth auth-photo">
      <aside className="auth-aside">
        {/* Worship photos that drift and fade into one another (free-to-use photos from Unsplash). */}
        <Slides />
        <div className="brand">
          <ChoirMark />
          <span>{church}</span>
          <i className="auth-eq" aria-hidden="true"><b /><b /><b /><b /><b /></i>
        </div>
        <p className="auth-quote">
          {t('One choir. One voice.').split(/(?<=\.)\s+/).map((line, i) => <span key={i} className={i % 2 ? 'out' : undefined}>{line}</span>)}
        </p>
        <div className="auth-ticker" aria-hidden="true">
          <span>{[0, 1].map((k) => [t('Your schedule'), t('The songs'), t('The choir'), t('Rehearsals'), t('Services')].map((w) => <em key={k + w}>{w}</em>))}</span>
        </div>
        <ul className="auth-points">
          <li><b>{t('Your schedule')}</b>{t('See when you serve and answer in one tap.')}</li>
          <li><b>{t('The songs')}</b>{t('Listen and practise before the service.')}</li>
          <li><b>{t('The choir')}</b>{t('Chat, announcements and rehearsals in one place.')}</li>
        </ul>
      </aside>
      <div className="auth-main">
        <div className="auth-card">
          <h1>{title}</h1>
          {sub && <p className="auth-sub">{sub}</p>}
          {children}
          <div className="auth-foot">
            <LangSwitch />
          </div>
        </div>
      </div>
      <i className="auth-progress" aria-hidden="true" />
      <i className="auth-count" aria-hidden="true" />
    </div>
  )
}

/** Separate entry point for members who use email instead of a password.
 * Only Supabase can establish a session. Normal role and MFA checks still run. */
export function EmailLogin() {
  const [busy,setBusy]=useState(false)
  const [info,setInfo]=useState('')
  const [error,setError]=useState('')
  const [address,setAddress]=useState('')
  async function verify(code:string) {
    if (busy || !address) return
    setBusy(true)
    setError('')
    try {
      const {error}=await supabase.auth.verifyOtp({email:address,token:code.trim(),type:'email'})
      if(error)setError(t('That code is invalid or expired. Use the newest code.'))
    } catch {
      setError(t('Could not reach the server. Check your connection and try again.'))
    } finally {
      setBusy(false)
    }
  }
  async function requestCode(email:string) {
    if (busy) return
    setBusy(true)
    setInfo('')
    setError('')
    try {
      const {error}=await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: false, emailRedirectTo: APP_URL },
      })
      if (error?.status === 429) setError(t('Please wait a minute before requesting another code.'))
      else if (error && error.code !== 'otp_disabled' && error.code !== 'user_not_found' && error.code !== 'signup_disabled')
        setError(t('Unable to request a code. Please try again later.'))
      else {
        setAddress(email.trim())
        setInfo(t('Enter the newest code from your email. Check spam if needed.'))
      }
    } catch {
      setError(t('Unable to request a code. Please try again later.'))
    } finally {
      setBusy(false)
    }
  }
  if(address) return <Shell title={t('Enter your code')} sub={address}>
    <form className="stack" key="verify-email" onSubmit={e=>void verify(formData(e).code)}>
      <p role="status">{info}</p>
      <Field label={t('Enter your code')}>
        <input autoFocus type="text" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" required maxLength={10} readOnly={busy}/>
      </Field>
      {error&&<p role="alert" className="notice bad">{error}</p>}
      <button disabled={busy} className="primary">{busy?t('Checking…'):t('Verify')}</button>
      <button type="button" disabled={busy} className="ghost" onClick={()=>{setAddress('');setInfo('');setError('')}}>{t('Use another email or request a new code')}</button>
    </form>
  </Shell>
  return <Shell title={t('Email sign-in')} sub={t('Enter the email linked to your choir account. No password needed.')}>
    <form className="stack" onSubmit={e=>void requestCode(formData(e).email)}>
      <Field label={t('Email')}>
        <input type="email" name="email" autoComplete="email" required disabled={busy}/>
      </Field>
      {error && <p role="alert" className="notice bad">{error}</p>}
      {info && <p role="status" className="notice good">{info}</p>}
      <button disabled={busy} className="primary">{busy?t('Please wait…'):t('Email me a code')}</button>
    </form>
  </Shell>
}

export function Login() {
  const [reveal, setReveal] = useState(false)
  const [mode, setMode] = useState<'in' | 'forgot'>('in')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(linkError && t('That email link did not work: {error}.', { error: linkError }))
  const [info, setInfo] = useState('')
  // Forgot password, step two: the address a code was emailed to. The code is typed here, in the app itself,
  // because a link in an email opens the phone's browser, not the app on the home screen.
  const [codeFor, setCodeFor] = useState('')

  const switchTo = (m: typeof mode) => {
    setReveal(false)
    setMode(m)
    setError('')
    setInfo('')
    setCodeFor('')
    expectNewPassword(false)
  }

  const useCode = async (code: string) => {
    setBusy(true)
    setError('')
    expectNewPassword()
    const { error } = await supabase.auth.verifyOtp({ email: codeFor, token: code.trim(), type: 'email' }).catch(() => ({ error: true }))
    if (error) {
      expectNewPassword(false)
      setError(t('That code is invalid or expired. Use the newest code.'))
    }
    setBusy(false)
  }

  const submit = async (f: Record<string, string>) => {
    setBusy(true)
    setError('')
    setInfo('')
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email: f.email.trim(), password: f.password })
      if (error) setError(error.message)
    } else {
      const { error } = await supabase.auth.signInWithOtp({ email: f.email.trim(), options: { shouldCreateUser: false, emailRedirectTo: APP_URL } })
      if (error?.status === 429) setError(t('Please wait a minute before requesting another code.'))
      else if (error && error.code !== 'otp_disabled' && error.code !== 'user_not_found' && error.code !== 'signup_disabled') setError(t('Unable to request a code. Please try again later.'))
      else setCodeFor(f.email.trim())
    }
    setBusy(false)
  }

  if (codeFor) return (
    <Shell title={t('Enter your code')} sub={codeFor}>
      <form className="stack" key="reset-code" style={{ gap: '.8rem' }} onSubmit={(e) => void useCode(formData(e).code)}>
        <p role="status">{t('We emailed you a code. Type it here, then you will choose a new password. Do not tap the link in the email.')}</p>
        <Field label={t('Enter your code')}>
          <input autoFocus type="text" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" required maxLength={10} readOnly={busy} />
        </Field>
        {error && <p role="alert" className="notice bad">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? t('Checking…') : t('Continue')}</button>
      </form>
      <div className="auth-links">
        <button className="ghost" onClick={() => switchTo('forgot')}>{t('Use another email or request a new code')}</button>
        <button className="ghost" onClick={() => switchTo('in')}>{t('Back to sign in')}</button>
      </div>
    </Shell>
  )

  return (
    <Shell
      title={mode === 'in' ? t('Sign in') : t('Reset your password')}
      sub={mode === 'in' ? t('Welcome back.') : t('We will email you a code. You type it here, then choose a new password.')}
    >
      <form className="stack" style={{ gap: '.8rem' }} onSubmit={(e) => void submit(formData(e))}>
        <Field label={t('Email')}>
          <input name="email" type="email" autoComplete="email" required autoFocus />
        </Field>
        {mode !== 'forgot' && (
          <Field label={t('Password')}>
            <span className="pw">
              <input
                name="password"
                type={reveal ? 'text' : 'password'}
                autoComplete="current-password"
                required
              />
              <button className="pw-toggle" type="button" aria-pressed={reveal} aria-label={reveal ? t('Hide password') : t('Show password')} onClick={() => setReveal(!reveal)}>
                {reveal ? t('Hide') : t('Show')}
              </button>
            </span>
          </Field>
        )}
        {mode === 'in' && <button className="forgot" type="button" onClick={() => switchTo('forgot')}>{t('Forgot password?')}</button>}
        {error && <p className="notice bad">{error}</p>}
        {info && <p className="notice good">{info}</p>}
        <button className="primary" disabled={busy}>
          {busy ? t('Please wait…') : mode === 'in' ? t('Sign in') : t('Email me a code')}
        </button>
      </form>
      <div className="auth-links">
        {mode !== 'in' && (
          <button className="ghost" onClick={() => switchTo('in')}>
            {t('Back to sign in')}
          </button>
        )}
      </div>
    </Shell>
  )
}

export function MfaChallenge() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const verify = async (code: string) => {
    setBusy(true)
    setError('')
    const { data } = await supabase.auth.mfa.listFactors()
    const factor = data?.totp[0]
    if (!factor) return void recheck()
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
    setBusy(false)
    if (error) {
      setError(t('That code is not right. Enter the newest code from your app.'))
      setAttempt((n) => n + 1)
    } else void recheck()
  }
  return (
    <Shell title={t('Enter your code')} sub={t('Open your authenticator app and type the 6 digits it shows for Church Planner.')}>
      <form className="code-form" onSubmit={(e) => void verify(formData(e).code.replace(/\D/g, ''))}>
        <CodeInput onComplete={(code) => void verify(code)} disabled={busy} attempt={attempt} />
        {error ? <p className="notice bad" role="alert">{error}</p> : <p className="code-hint">{busy ? t('Checking…') : t('The code changes every 30 seconds.')}</p>}
        <button className="primary" disabled={busy}>
          {t('Verify')}
        </button>
      </form>
      <p className="code-lost">
        <strong>{t('Lost your phone?')}</strong> {t('Ask an administrator to reset your two-step verification.')}
      </p>
      <button className="ghost sm wait-out" onClick={() => void signOut()}>
        {t('Sign in as someone else')}
      </button>
    </Shell>
  )
}

export function Pending({ email }: { email: string }) {
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState('')
  const check = async (quiet: boolean) => {
    if (!quiet) setChecking(true)
    await recheck(true)
    // Still here means not approved yet (an approval swaps this screen for the app).
    if (!quiet) {
      setChecking(false)
      setChecked(new Date().toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }))
    }
  }
  // Look again by itself, so the person gets in without having to keep tapping.
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && void check(true)
    const timer = setInterval(again, 30000)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [])
  return (
    <Shell title={t('Almost there')} sub={t('Your account is ready. A choir leader just needs to let you in.')}>
      <ol className="wait-steps">
        <li className="done">
          <i aria-hidden="true">✓</i>
          <div>
            <strong>{t('Account created')}</strong>
            <span>{email}</span>
          </div>
        </li>
        <li className="now">
          <i aria-hidden="true" />
          <div>
            <strong>{t('Waiting for a leader to approve you')}</strong>
            <span>{t('Tell your choir leader you signed up. They approve you in Settings → Team.')}</span>
          </div>
        </li>
        <li>
          <i aria-hidden="true" />
          <div>
            <strong>{t('You are in')}</strong>
            <span>{t('This page opens the app by itself once you are approved.')}</span>
          </div>
        </li>
      </ol>
      <button className="primary wait-check" disabled={checking} onClick={() => void check(false)}>
        {checking ? t('Checking…') : t('Check now')}
      </button>
      <p className="wait-note" role="status">
        {checked ? t('Not approved yet. Last checked at {time}.', { time: checked }) : t('We check again every 30 seconds.')}
      </p>
      <button className="ghost sm wait-out" onClick={() => void signOut()}>
        {t('Wrong email? Sign out')}
      </button>
    </Shell>
  )
}

export function NewPassword({ invite }: { invite: boolean }) {
  const [error, setError] = useState('')
  return (
    <Shell title={invite ? t('Welcome! Choose a password') : t('Choose a new password')}>
      {invite && <p style={{ marginBottom: '.8rem' }}>{t("You've been invited to your church's planner. Set a password to finish.")}</p>}
      <form
        className="stack"
        style={{ gap: '.8rem' }}
        onSubmit={async (e) => {
          const f = formData(e)
          const { error } = await supabase.auth.updateUser({ password: f.password })
          if (error) setError(error.message)
          else void recheck()
        }}
      >
        <Field label={invite ? t('Password (at least 8 characters)') : t('New password (at least 8 characters)')}>
          <input name="password" type="password" minLength={8} autoComplete="new-password" required autoFocus />
        </Field>
        {error && <p className="notice bad">{error}</p>}
        <button className="primary">{t('Save password')}</button>
      </form>
    </Shell>
  )
}

export function Message({ title, text, retry }: { title: string; text?: string; retry?: boolean }) {
  return (
    <Shell title={title}>
      {text ? (
        <p>{text}</p>
      ) : (
        <div className="skeleton" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      )}
      {retry && (
        <div className="row" style={{ marginTop: '1rem' }}>
          <button className="primary" onClick={() => void recheck()}>
            {t('Try again')}
          </button>
          <button onClick={() => void signOut()}>{t('Sign out')}</button>
        </div>
      )}
    </Shell>
  )
}
