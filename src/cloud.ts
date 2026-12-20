import { createClient } from '@supabase/supabase-js'

// These two values are safe to publish: the database only answers signed-in,
// approved members (row level security), so the key alone reads nothing.
const SUPABASE_URL = 'https://vjigzlatvnjfwkbxskni.supabase.co'
const SUPABASE_KEY = 'sb_publishable_gw-mlGuAfDOsRfQCOg7fOw_6_TZHeM7'

// PKCE keeps email links in the query string, leaving the #/ hash to the app's router.
export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce' } })
