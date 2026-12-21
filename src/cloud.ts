import { captureSpotifyReturn } from './spotify'
import { createClient } from '@supabase/supabase-js'

// These two values are safe to publish: the database only answers signed-in,
// approved members (row level security), so the key alone reads nothing.
export const SUPABASE_URL = 'https://vjigzlatvnjfwkbxskni.supabase.co'
const SUPABASE_KEY = 'sb_publishable_gw-mlGuAfDOsRfQCOg7fOw_6_TZHeM7'

// Email links (invite, confirm, reset) return with their details in the URL hash.
// Read them before the client below consumes and clears the hash.
captureSpotifyReturn()
const arrival = new URLSearchParams(location.hash.replace(/^#/, ''))

/** True when this page load came from clicking an invitation email. */
export const arrivedByInvite = arrival.get('type') === 'invite'

// The app's own invitation and password links carry a one-time token in the address
// (?token_hash=…&type=invite|recovery). They do not depend on the redirect settings in Supabase.
const query = new URLSearchParams(location.search)
const linkType = query.get('type')
/** The one-time token from an invitation or password link, if this page load came from one. */
export const emailLink =
  query.get('token_hash') && (linkType === 'invite' || linkType === 'recovery')
    ? { token: query.get('token_hash')!, type: linkType as 'invite' | 'recovery' }
    : null
// Take the token out of the address bar so it is not bookmarked, shared or sent again on reload.
if (emailLink) history.replaceState(null, '', location.pathname + location.hash)

/** Human-readable reason an email link failed (for example, it expired), or ''. */
export const linkError = arrival.get('error_description') ?? ''

/** Where email links should bring people back to: wherever the app is hosted. */
/** Where email links should land. Links sent while testing on a developer's computer still point at the published app. */
export const APP_URL = /^(localhost|127\.)/.test(location.hostname)
  ? 'https://church-planner.github.io/'
  : location.origin + location.pathname

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)
