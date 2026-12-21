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

/** Human-readable reason an email link failed (for example, it expired), or ''. */
export const linkError = arrival.get('error_description') ?? ''

/** Where email links should bring people back to: wherever the app is hosted. */
/** Where email links should land. Links sent while testing on a developer's computer still point at the published app. */
export const APP_URL = /^(localhost|127\.)/.test(location.hostname)
  ? 'https://church-planner.github.io/'
  : location.origin + location.pathname

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)
