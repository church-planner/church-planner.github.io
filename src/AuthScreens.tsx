import { ChoirMark } from './icons'
import { useEffect, useState, type ReactNode } from 'react'
import { recheck, signOut } from './auth'
import { APP_URL, linkError, supabase } from './cloud'
import { locale, t } from './i18n'
import { CodeInput, Field, LangSwitch, formData } from './ui'

export function Shell({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  const church = localStorage.getItem('cp-church-name') || 'Church Planner'
  return (
    <div className="auth auth-photo">
      <aside className="auth-aside">
        {/* Worship photos that drift and fade into one another (free-to-use photos from Unsplash). */}
        <div className="slides" aria-hidden="true">
          {[5, 6, 2, 8, 10, 3, 12, 9, 11, 4, 1, 7].map((n, i) => (
            <span key={n} style={{ backgroundImage: `url(./slides/worship-${n}.jpg)`, animationDelay: `${i * 7}s` }} />
          ))}
        </div>
        <div className="brand">
          <ChoirMark />
          <span>{church}</span>
        </div>
        <p className="auth-quote">{t('One choir. One voice.')}</p>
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
    </div>
  )
}

export function Login() {
  const [reveal, setReveal] = useState(false)
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(linkError && t('That email link did not work: {error}.', { error: linkError }))
  const [info, setInfo] = useState('')

  const switchTo = (m: typeof mode) => {
    setReveal(false)
    setMode(m)
    setError('')
    setInfo('')
  }

  const submit = async (f: Record<string, string>) => {
    setBusy(true)
    setError('')
    setInfo('')
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email: f.email.trim(), password: f.password })
      if (error) setError(error.message)
    } else if (mode === 'up') {
      const { data, error } = await supabase.auth.signUp({
        email: f.email,
        password: f.password,
        options: { emailRedirectTo: APP_URL },
      })
      if (error) setError(error.message)
      else if (!data.session) {
        setMode('in')
        setInfo(t('Account created. Open the confirmation link we emailed you, then sign in here.'))
      }
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(f.email, { redirectTo: APP_URL })
      if (error) setError(error.message)
      else setInfo(t('If that email has an account, a reset link is on its way. Open it in this browser.'))
    }
    setBusy(false)
  }

  return (
    <Shell
      title={mode === 'in' ? t('Sign in') : mode === 'up' ? t('Create your account') : t('Reset your password')}
      sub={mode === 'in' ? t('Welcome back. Use the email your leader invited.') : mode === 'up' ? t('Use the email your leader has for you.') : t('We will email you a link to choose a new password.')}
    >
      <form className="stack" style={{ gap: '.8rem' }} onSubmit={(e) => void submit(formData(e))}>
        <Field label={t('Email')}>
          <input name="email" type="email" autoComplete="email" required autoFocus />
        </Field>
        {mode !== 'forgot' && (
          <Field label={mode === 'up' ? t('Password (at least 8 characters)') : t('Password')}>
            <span className="pw">
              <input
                name="password"
                type={reveal ? 'text' : 'password'}
                minLength={mode === 'up' ? 8 : undefined}
                autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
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
          {busy ? t('Please wait…') : mode === 'in' ? t('Sign in') : mode === 'up' ? t('Create account') : t('Send reset link')}
        </button>
      </form>
      <div className="auth-links">
        {mode !== 'in' && (
          <button className="ghost" onClick={() => switchTo('in')}>
            {t('Back to sign in')}
          </button>
        )}
        {mode === 'in' && (
          <>
            <span className="muted">{t('New here?')}</span>
            <button className="ghost" onClick={() => switchTo('up')}>
              {t('Create an account')}
            </button>
          </>
        )}
      </div>
      {mode === 'up' && (
        <p className="muted small">
          {t("The first account created becomes the church administrator. Everyone after that needs the administrator's approval before they can see any data.")}
        </p>
      )}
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
