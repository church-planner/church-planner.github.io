import { createClient } from 'npm:@supabase/supabase-js@2'

// Admin-only actions that need the service key:
//   { action: 'invite', email, redirectTo }  emails an invitation and pre-approves the person
//   { action: 'reset-mfa', userId }          removes someone's two-step verification
// JWT verification is done here (verify_jwt = false at the gateway).

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller.user) return json({ error: 'Please sign in again.' }, 401)

  const { data: me } = await admin.from('members').select('role').eq('user_id', caller.user.id).maybeSingle()
  if (me?.role !== 'admin') return json({ error: 'Only an administrator can do this.' }, 403)

  // An admin who uses two-step verification must have completed it in this session.
  const hasMfa = (caller.user.factors ?? []).some((f) => f.status === 'verified')
  let aal = ''
  try {
    aal = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal ?? ''
  } catch {
    // unreadable token: treated as not verified
  }
  if (hasMfa && aal !== 'aal2') return json({ error: 'Finish two-step verification first.' }, 403)

  let body: { action?: unknown; email?: unknown; redirectTo?: unknown; userId?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  if (body.action === 'reset-mfa') {
    const userId = typeof body.userId === 'string' ? body.userId : ''
    const { data: target } = await admin.from('members').select('user_id').eq('user_id', userId).maybeSingle()
    if (!target) return json({ error: 'That person was not found.' }, 404)
    const { data: list, error } = await admin.auth.admin.mfa.listFactors({ userId })
    if (error) return json({ error: error.message }, 500)
    for (const factor of list.factors) await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId })
    return json({ status: 'reset', removed: list.factors.length })
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: 'Enter a valid email address.' }, 400)
  const redirectTo = typeof body.redirectTo === 'string' && /^https?:\/\//.test(body.redirectTo) ? body.redirectTo : undefined

  // Someone who already signed up: approve them instead of emailing again.
  const { data: existing } = await admin.from('members').select('user_id, role').eq('email', email).maybeSingle()
  if (existing) {
    if (existing.role !== 'pending') return json({ status: 'already' })
    const { error } = await admin.from('members').update({ role: 'staff' }).eq('user_id', existing.user_id)
    return error ? json({ error: error.message }, 500) : json({ status: 'approved' })
  }

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo })
  let userId = invited?.user?.id
  let status = 'invited'

  if (inviteError || !userId) {
    // The address may already have an account that never opened the app: approve it.
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
    const found = list?.users.find((u) => (u.email ?? '').toLowerCase() === email)
    if (!found) return json({ error: inviteError?.message ?? 'Could not send the invitation.' }, 400)
    userId = found.id
    status = 'approved'
  }

  const { error: memberError } = await admin.from('members').upsert({ user_id: userId, email, role: 'staff' })
  if (memberError) return json({ error: memberError.message }, 500)
  return json({ status })
})
