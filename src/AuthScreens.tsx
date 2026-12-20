import { useState, type ReactNode } from 'react'
import { recheck, signOut } from './auth'
import { APP_URL, linkError, supabase } from './cloud'
import { Field, formData } from './ui'

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-aside">
        <div className="brand">
          <span className="brand-mark">C</span>
          Church Planner
        </div>
        <p className="auth-quote">Plan Sundays and care for your people, in one place.</p>
        <ul className="auth-points">
          <li>Services, songs and volunteer schedules</li>
          <li>Groups, events and check-ins</li>
          <li>Giving records your whole team shares</li>
        </ul>
      </aside>
      <div className="auth-main">
        <div className="auth-card">
          <h1>{title}</h1>
          {children}
        </div>
      </div>
    </div>
  )
}

export function Login() {
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(linkError && `That email link did not work: ${linkError}.`)
  const [info, setInfo] = useState('')

  const switchTo = (m: typeof mode) => {
    setMode(m)
    setError('')
    setInfo('')
  }

  const submit = async (f: Record<string, string>) => {
    setBusy(true)
    setError('')
    setInfo('')
    if (mode === 'in') {
      const id = f.email.trim()
      if (id.includes('@')) {
        const { error } = await supabase.auth.signInWithPassword({ email: id, password: f.password })
        if (error) setError(error.message)
      } else {
        // A phone number: the server finds the matching account and signs in.
        const { data, error } = await supabase.functions.invoke('phone-login', { body: { phone: id, password: f.password } })
        const tokens = data as { access_token: string; refresh_token: string } | null
        if (error || !tokens) setError('Wrong phone number or password.')
        else await supabase.auth.setSession(tokens)
      }
    } else if (mode === 'up') {
      const { data, error } = await supabase.auth.signUp({
        email: f.email,
        password: f.password,
        options: { emailRedirectTo: APP_URL },
      })
      if (error) setError(error.message)
      else if (!data.session) {
        setMode('in')
        setInfo('Account created. Open the confirmation link we emailed you, then sign in here.')
      }
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(f.email, { redirectTo: APP_URL })
      if (error) setError(error.message)
      else setInfo('If that email has an account, a reset link is on its way. Open it in this browser.')
    }
    setBusy(false)
  }

  return (
    <Shell title={mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create your account' : 'Reset your password'}>
      <form className="stack" style={{ gap: '.8rem' }} onSubmit={(e) => void submit(formData(e))}>
        <Field label={mode === 'in' ? 'Email or phone number' : 'Email'}>
          <input name="email" type={mode === 'in' ? 'text' : 'email'} autoComplete="username" required autoFocus key={mode} />
        </Field>
        {mode !== 'forgot' && (
          <Field label={mode === 'up' ? 'Password (at least 8 characters)' : 'Password'}>
            <input
              name="password"
              type="password"
              minLength={mode === 'up' ? 8 : undefined}
              autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
              required
            />
          </Field>
        )}
        {error && <p className="notice bad">{error}</p>}
        {info && <p className="notice good">{info}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send reset link'}
        </button>
      </form>
      <div className="auth-links">
        {mode !== 'in' && (
          <button className="ghost" onClick={() => switchTo('in')}>
            Back to sign in
          </button>
        )}
        {mode === 'in' && (
          <>
            <button className="ghost" onClick={() => switchTo('up')}>
              Create an account
            </button>
            <button className="ghost" onClick={() => switchTo('forgot')}>
              Forgot password?
            </button>
          </>
        )}
      </div>
      {mode === 'up' && (
        <p className="muted small">
          The first account created becomes the church administrator. Everyone after that needs the administrator's
          approval before they can see any data.
        </p>
      )}
    </Shell>
  )
}

export function MfaChallenge() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Shell title="Enter your code">
      <p style={{ marginBottom: '.8rem' }}>Open your authenticator app and enter the 6-digit code for Church Planner.</p>
      <form
        className="stack"
        style={{ gap: '.8rem' }}
        onSubmit={async (e) => {
          const code = formData(e).code.replace(/\s/g, '')
          setBusy(true)
          const { data } = await supabase.auth.mfa.listFactors()
          const factor = data?.totp[0]
          if (!factor) return void recheck()
          const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
          setBusy(false)
          if (error) setError('That code is not right. Enter the newest code from your app.')
          else void recheck()
        }}
      >
        <Field label="6-digit code">
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus />
        </Field>
        {error && <p className="notice bad">{error}</p>}
        <button className="primary" disabled={busy}>
          Verify
        </button>
      </form>
      <div className="auth-links">
        <button className="ghost" onClick={() => void signOut()}>
          Sign in as someone else
        </button>
      </div>
      <p className="muted small">Lost your phone? Ask an administrator to reset your two-step verification.</p>
    </Shell>
  )
}

export function Pending({ email }: { email: string }) {
  return (
    <Shell title="Waiting for approval">
      <p>
        You're signed in as <strong>{email}</strong>, but an administrator of this church needs to approve your access.
        Ask them to open <em>Settings → Team access</em>.
      </p>
      <div className="row" style={{ marginTop: '1rem' }}>
        <button className="primary" onClick={() => void recheck()}>
          Check again
        </button>
        <button onClick={() => void signOut()}>Sign out</button>
      </div>
    </Shell>
  )
}

export function NewPassword({ invite }: { invite: boolean }) {
  const [error, setError] = useState('')
  return (
    <Shell title={invite ? 'Welcome! Choose a password' : 'Choose a new password'}>
      {invite && <p style={{ marginBottom: '.8rem' }}>You've been invited to your church's planner. Set a password to finish.</p>}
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
        <Field label={invite ? 'Password (at least 8 characters)' : 'New password (at least 8 characters)'}>
          <input name="password" type="password" minLength={8} autoComplete="new-password" required autoFocus />
        </Field>
        {error && <p className="notice bad">{error}</p>}
        <button className="primary">Save password</button>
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
            Try again
          </button>
          <button onClick={() => void signOut()}>Sign out</button>
        </div>
      )}
    </Shell>
  )
}
