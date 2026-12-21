import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'

// Admin-only actions that need the service key:
//   { action: 'invite', email, redirectTo }  emails an invitation and pre-approves the person;
//                                            someone who already has a login is approved and
//                                            emailed a note with the sign-in link instead
//   { action: 'reset-mfa', userId }          removes someone's two-step verification
// JWT verification is done here (verify_jwt = false at the gateway).

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const DEFAULT_APP_URL = 'https://church-planner.github.io/'
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// Tells someone who already has a login that they can now open the app.
// Returns false when email sending is not set up or the message was refused.
async function sendAccessEmail(admin: ReturnType<typeof createClient>, to: string, redirectTo?: string): Promise<boolean> {
  const user = Deno.env.get('SMTP_USER')
  const pass = Deno.env.get('SMTP_PASS')
  if (!user || !pass) return false
  try {
    const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
    const settings = (meta?.data ?? {}) as Record<string, unknown>
    const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Your church'
    const url = redirectTo ?? (typeof settings.appUrl === 'string' && settings.appUrl ? settings.appUrl : DEFAULT_APP_URL)
    const heading = 'You now have access'
    const intro = `You have been given access to the ${church} choir planner. Sign in with this email address and the password you chose earlier.`
    const note = 'Forgot your password? Choose "Forgot password" on the sign-in page to set a new one. If you were not expecting this message, you can ignore it.'
    const html = `<div style="background:#f2f4fb;padding:32px 16px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;">
<tr><td style="background:#1e3a9f;padding:24px 32px;color:#ffffff;font-size:18px;font-weight:bold;">${esc(church)}</td></tr>
<tr><td style="padding:32px;">
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.2;color:#101828;">${heading}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.55;color:#475467;">${esc(intro)}</p>
<a href="${esc(url)}" style="display:inline-block;background:#2f55d4;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:13px 26px;border-radius:10px;">Sign in</a>
<p style="margin:28px 0 0;font-size:13px;line-height:1.5;color:#667085;">${esc(note)}</p>
</td></tr></table></div>`
    const text = [heading, intro, `Sign in: ${url}`, note, `— ${church}`].join('\n\n')
    const mailer = nodemailer.createTransport({
      host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    })
    await mailer.sendMail({ from: `"${church.replace(/"/g, '')}" <${user}>`, to, subject: `You now have access to ${church}`, html, text })
    return true
  } catch (e) {
    console.error('access email failed', e)
    return false
  }
}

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
    if (error) return json({ error: error.message }, 500)
    return json({ status: 'approved', emailed: await sendAccessEmail(admin, email, redirectTo) })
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
  return json({ status, emailed: status === 'approved' ? await sendAccessEmail(admin, email, redirectTo) : true })
})
