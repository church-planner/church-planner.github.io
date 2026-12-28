import { useSyncExternalStore } from 'react'
import type { Session } from '@supabase/supabase-js'
import { arrivedByInvite, emailLink, supabase } from './cloud'
import { disconnectSpotify } from './spotify'
import { startSync, stopSync } from './store'

/** 'admin' manages everything; 'staff' is the standard, view-only level. */
export type Role = 'admin' | 'staff'

export type Auth =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'recovery'; invite: boolean }
  | { status: 'mfa' }
  | { status: 'pending'; email: string }
  | { status: 'member'; role: Role; email: string; userId: string }
  | { status: 'error'; message: string }

const ROLE_KEY = 'church-planner-role-v1'

let state: Auth = { status: 'loading' }
let inviteHandled = false
/** Set while someone who forgot their password types the emailed code: once it is accepted they choose a new password. */
let choosing = false
export const expectNewPassword = (on = true) => { choosing = on }
/** True while the token of an invitation or password link is being checked. */
let openingLink = !!emailLink
const listeners = new Set<() => void>()

function set(next: Auth) {
  if (state.status === 'member' && (next.status !== 'member' || next.userId !== state.userId || next.role !== state.role))
    disconnectSpotify()
  state = next
  listeners.forEach((l) => l())
}

export function useAuth(): Auth {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

/** For event handlers and non-component code; components should use useIsAdmin. */
export const isAdminNow = () => state.status === 'member' && state.role === 'admin'

export function useIsAdmin() {
  const auth = useAuth()
  return auth.status === 'member' && auth.role === 'admin'
}

async function resolve(session: Session | null) {
  if (!session) {
    stopSync(false)
    set({ status: 'signedOut' })
    return
  }
  const userId = session.user.id
  const email = session.user.email ?? ''
  if (state.status === 'member' && state.userId === userId) return // tab refocus, nothing changed

  // Someone with two-step verification turned on must enter a code before anything loads.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
    stopSync(false)
    return set({ status: 'mfa' })
  }

  let role: string | null = null
  const { data, error } = await supabase.rpc('join_church')
  if (error) {
    // Offline: fall back to the role this device last saw for this user.
    const [cachedUser, cachedRole] = (localStorage.getItem(ROLE_KEY) ?? '').split(':')
    if (cachedUser === userId) role = cachedRole
    if (!role) return set({ status: 'error', message: 'Could not reach the server. Check your connection and try again.' })
  } else {
    role = data as string
    localStorage.setItem(ROLE_KEY, `${userId}:${role}`)
  }

  if (role === 'admin' || role === 'staff') {
    set({ status: 'member', role, email, userId })
    void startSync(role === 'admin', `${userId}:${role}`)
  } else {
    stopSync(false)
    set({ status: 'pending', email })
  }
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'TOKEN_REFRESHED') return
  if (event === 'PASSWORD_RECOVERY') return set({ status: 'recovery', invite: false })
  // The app's own email link is being opened: openEmailLink() below decides what to show.
  if (openingLink) return
  // An invited person arrives signed in but has no password yet: ask for one first.
  if (arrivedByInvite && session && !inviteHandled) {
    inviteHandled = true
    return set({ status: 'recovery', invite: true })
  }
  if (choosing && session && event === 'SIGNED_IN') {
    choosing = false
    return set({ status: 'recovery', invite: false })
  }
  if (state.status === 'recovery' && session) return // stay on the new-password form
  // Supabase forbids calling its own API from inside this callback, so defer.
  setTimeout(() => void resolve(session), 0)
})

// An invitation or password link: trade its one-time token for a session, then ask for a password.
if (emailLink) {
  void supabase.auth.verifyOtp({ token_hash: emailLink.token, type: emailLink.type }).then(({ data, error }) => {
    openingLink = false
    if (error || !data.session)
      return set({ status: 'error', message: 'This link has expired or was already used. Ask your choir leader to invite you again, or use "Forgot password?" on the sign-in page.' })
    set({ status: 'recovery', invite: true })
  })
}

/** Re-checks the signed-in user's role (used by "Check again", after a password reset, after a code). */
/** Looks up the person's access again. `quiet` keeps the current screen up while it looks. */
export async function recheck(quiet = false) {
  const { data } = await supabase.auth.getSession()
  if (!quiet && state.status !== 'member') set({ status: 'loading' })
  await resolve(data.session)
}

export async function signOut() {
  disconnectSpotify()
  stopSync(true)
  localStorage.removeItem(ROLE_KEY)
  // Only this device: signing out on a phone must not sign the same person out everywhere else.
  await supabase.auth.signOut({ scope: 'local' })
}
