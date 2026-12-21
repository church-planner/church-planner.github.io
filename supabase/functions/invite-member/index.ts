import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'

// Admin-only actions that need the service key:
//   { action: 'invite', email, redirectTo }  emails an invitation and pre-approves the person;
//                                            someone who already has a login is approved and
//                                            emailed a note with the sign-in link instead; an
//                                            address invited before gets a fresh link to choose
//                                            a password, never a bare sign-in page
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

// Tells someone who already has a login that they can now open the app. With `setPassword` the
// button is a one-time link that opens the "choose a password" step instead of the sign-in page.
// Returns false when email sending is not set up or the message was refused.
async function sendAccessEmail(admin: ReturnType<typeof createClient>, to: string, redirectTo?: string, setPassword = false): Promise<boolean> {
  const user = Deno.env.get('SMTP_USER')
  const pass = Deno.env.get('SMTP_PASS')
  if (!user || !pass) return false
  try {
    const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
    const settings = (meta?.data ?? {}) as Record<string, unknown>
    const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Your church'
    const url = redirectTo ?? (typeof settings.appUrl === 'string' && settings.appUrl ? settings.appUrl : DEFAULT_APP_URL)
    let link = url
    if (setPassword) {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: to, options: { redirectTo: url } })
      if (error || !data?.properties?.action_link) return false
      link = data.properties.action_link
    }
    const heading = setPassword ? "You're invited to the choir planner" : 'You now have access'
    const intro = setPassword
      ? `You have been invited to join the ${church} choir planner. Tap the button, choose a password, and you are in.`
      : `You have been given access to the ${church} choir planner. Sign in with this email address and the password you chose earlier.`
    const note = setPassword
      ? 'This link works once and expires after 1 hour. If it has expired, ask your choir leader to invite you again. If you were not expecting this message, you can ignore it.'
      : 'Forgot your password? Choose "Forgot password" on the sign-in page to set a new one. If you were not expecting this message, you can ignore it.'
    const button = setPassword ? 'Choose a password' : 'Sign in'
    const html = `<div style="margin:0;padding:12px 8px;background:#f3efe9;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#17130f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td style="background:#17130f;padding:14px 20px;color:#ffffff;font-size:13px;line-height:1.3;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">${esc(church)}</td></tr>
<tr><td style="padding:22px 20px 20px;">
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.2;color:#17130f;">${heading}</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#5c5348;">${esc(intro)}</p>
<a href="${esc(link)}" style="display:block;background:#a4541f;color:#ffffff;text-decoration:none;text-align:center;font-size:16px;font-weight:bold;padding:14px 16px;border-radius:10px;">${button}</a>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#857a6c;">${esc(note)}</p>
</td></tr></table></div>`
    const text = [heading, intro, `${button}: ${link}`, note, `— ${church}`].join('\n\n')
    const mailer = nodemailer.createTransport({
      host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    })
    await mailer.sendMail({ from: `"${church.replace(/"/g, '')}" <${user}>`, to, subject: setPassword ? `You're invited to the ${church} choir planner` : `You now have access to ${church}`, html, text })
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
    // Invited before (or removed and invited again): send a fresh link to choose a password.
    status = 'reinvited'
  }

  const { error: memberError } = await admin.from('members').upsert({ user_id: userId, email, role: 'staff' })
  if (memberError) return json({ error: memberError.message }, 500)
  return json({ status, emailed: status === 'reinvited' ? await sendAccessEmail(admin, email, redirectTo, true) : true })
})
