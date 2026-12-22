import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'

// Admin-only actions that need the service key:
//   { action: 'invite', email, redirectTo }  emails an invitation and pre-approves the person;
//                                            someone who already has a login is approved and
//                                            emailed a note with the sign-in link instead.
//                                            Invitations are sent by this function itself, with a
//                                            link straight to the app (?token_hash=…), so they do
//                                            not depend on the Site URL / redirect list in Supabase.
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

// Emails the person. With a `token` the button opens the app's "choose a password" step (a one-time
// link); without one it is the plain sign-in page, for someone who already chose a password.
// Returns false when email sending is not set up or the message was refused.
async function sendAccessEmail(admin: ReturnType<typeof createClient>, to: string, redirectTo?: string, token?: { hash: string; type: 'invite' | 'recovery' }): Promise<boolean> {
  const setPassword = !!token
  const user = Deno.env.get('SMTP_USER')
  const pass = Deno.env.get('SMTP_PASS')
  if (!user || !pass) return false
  try {
    const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
    const settings = (meta?.data ?? {}) as Record<string, unknown>
    const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName.replace(/\s+/g, ' ').trim() : 'Your church'
    const appUrl = typeof settings.appUrl === 'string' && /^https:\/\//.test(settings.appUrl) ? settings.appUrl : DEFAULT_APP_URL
    const url = redirectTo ?? (typeof settings.appUrl === 'string' && settings.appUrl ? settings.appUrl : DEFAULT_APP_URL)
    let link = url
    if (token) {
      const target = new URL(url)
      target.hash = ''
      target.search = `?token_hash=${encodeURIComponent(token.hash)}&type=${token.type}`
      link = target.toString()
    }
    const heading = setPassword ? "You're invited to the choir planner" : 'You now have access'
    const intro = setPassword
      ? `You have been invited to join the ${church} choir planner. Tap the button, choose a password, and you are in.`
      : `You have been given access to the ${church} choir planner. Sign in with this email address and the password you chose earlier.`
    const note = setPassword
      ? 'This link works once and expires soon, so please use it today. If it has expired, open the app, choose "Forgot password" on the sign-in page and enter this email address. If you were not expecting this message, you can ignore it.'
      : 'Forgot your password? Choose "Forgot password" on the sign-in page to set a new one. If you were not expecting this message, you can ignore it.'
    const button = setPassword ? 'Choose a password' : 'Sign in'
    const html = `<div style="margin:0;padding:12px 8px;background:#f3efe9;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#17130f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td align="center" style="background:#ffffff;padding:18px 20px 14px;border-bottom:1px solid #e6dfd5;"><img src="${esc(appUrl)}logo.png" width="168" alt="${esc(church)}" style="display:block;width:168px;max-width:60%;height:auto;border:0;margin:0 auto;color:#17130f;font-size:14px;font-weight:bold;"></td></tr>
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

  // The scheduled "access" send: invites everyone in People who has an email but no login yet.
  // It proves itself with the private key kept in the database, and can only ever run once.
  const { data: key } = await admin.from('app_secrets').select('value').eq('name', 'cron').maybeSingle()
  const secret = req.headers.get('x-cron-secret') ?? ''
  if (secret) {
    if (!same(secret, String(key?.value ?? ''))) return json({ error: 'Not allowed.' }, 403)
    const snapshot=new Date().toISOString()
    const {data:job,error:readError}=await admin.from('mail_jobs').select('due,paused,done').eq('name','access').maybeSingle()
    if(readError || !job) return json({error:'Schedule unavailable'},503)
    if(job.paused || Date.parse(job.due)>Date.now()) return json({status:'not-due'})
    const [{data:peopleRows,error:pe},{data:memberRows,error:me}]=await Promise.all([
      admin.from('records').select('data').eq('collection','people').eq('deleted',false),
      admin.from('members').select('email'),
    ])
    if(pe||me) return json({error:'Directory unavailable'},503)
    const recipients:{address:string,batch:string}[]=[]
    const have = new Set((memberRows ?? []).map((m) => String(m.email ?? '').trim().toLowerCase()))
    const counts = { invited: 0, failed: 0 }
    for (const row of peopleRows ?? []) {
      const p = row.data as Record<string, unknown>
      const email = String(p.email ?? '').trim().toLowerCase()
      if (p.status === 'inactive' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || have.has(email)) continue
      have.add(email)
      recipients.push({address:email,batch:job.due})
    }
    if(!job.done){
      const q=await admin.rpc('queue_mail',{kind:'access',expected_due:job.due,recipients})
      if(q.error||!q.data)return json({error:'Batch unavailable'},503)
    }
    const check=await admin.rpc('reconcile_mail',{kind:'access',live:recipients,snapshot_time:snapshot})
    if(check.error)return json({error:'Queue unavailable'},503)
    for(const {address:email} of recipients){
      const {data:ticket,error} = await admin.rpc('reserve_mail',{kind:'access',cycle:job.due,address:email})
      if (error) return json({error:'Unable to reserve invitation'},503)
      if (!ticket) continue
      const result = await invite(admin, email)
      const failed = 'error' in result || !result.emailed
      await admin.from('mail_attempts').update({state:failed?'unknown':'accepted'}).eq('id',ticket)
      if (failed) counts.failed++
      else counts.invited++
    }
    return json({ status: 'ok', ...counts })
  }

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

  const result = await invite(admin, email, redirectTo)
  return 'error' in result ? json({ error: result.error }, result.code) : json(result)
})

/** Compares two strings without revealing, through timing, how much of them matched. */
function same(a: string, b: string) {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Creates the account for a new address, approves it, and emails the link to choose a password. */
async function invite(admin: ReturnType<typeof createClient>, email: string, redirectTo?: string): Promise<{ status: string; emailed: boolean } | { error: string; code: number }> {
  // A new address: create the account and get its one-time invitation token (Supabase sends no email itself).
  let type: 'invite' | 'recovery' = 'invite'
  let status = 'invited'
  let userId = ''
  let hash = ''
  const fresh = await admin.auth.admin.generateLink({ type: 'invite', email })
  if (!fresh.error && fresh.data?.user?.id && fresh.data.properties?.hashed_token) {
    userId = fresh.data.user.id
    hash = fresh.data.properties.hashed_token
  } else {
    // Invited before (or removed and invited again): the account exists, so send a fresh link to choose a password.
    const again = await admin.auth.admin.generateLink({ type: 'recovery', email })
    if (again.error || !again.data?.user?.id || !again.data.properties?.hashed_token)
      return { error: again.error?.message ?? fresh.error?.message ?? 'Could not send the invitation.', code: 400 }
    type = 'recovery'
    status = 'reinvited'
    userId = again.data.user.id
    hash = again.data.properties.hashed_token
  }

  const { error: memberError } = await admin.from('members').upsert({ user_id: userId, email, role: 'staff' })
  if (memberError) return { error: memberError.message, code: 500 }
  return { status, emailed: await sendAccessEmail(admin, email, redirectTo, { hash, type }) }
}
