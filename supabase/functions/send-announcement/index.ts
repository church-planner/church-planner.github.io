import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'

// Emails one saved announcement to every approved member. Admin only.
//   { id }  the announcement's id; its text is read from the database, never taken from the request.
//   { test: true, title, body }  sends that draft to the calling administrator only.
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
const oneLine = (v: string) => v.replace(/[\r\n]+/g, ' ').trim()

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

  let body: { id?: unknown; test?: unknown; title?: unknown; body?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }
  const test = body.test === true
  const id = typeof body.id === 'string' ? body.id : ''
  let a: Record<string, unknown>
  if (test) a = { title: body.title, body: body.body }
  else {
    const { data: row } = await admin.from('records').select('data, deleted').eq('collection', 'announcements').eq('id', id).maybeSingle()
    if (!row || row.deleted) return json({ error: 'That announcement was not found.' }, 404)
    a = row.data as Record<string, unknown>
  }
  const title = oneLine(typeof a.title === 'string' ? a.title : '').slice(0, 120)
  const message = (typeof a.body === 'string' ? a.body : '').slice(0, 2000)
  if (!title) return json({ error: 'The announcement has no title.' }, 400)

  // The same announcement is not emailed twice within two minutes (double taps, retries).
  if (!test) {
    const { data: mark } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', `emailed-${id}`).maybeSingle()
    const last = Date.parse(String((mark?.data as Record<string, unknown> | undefined)?.at ?? ''))
    if (last && Date.now() - last < 120000) return json({ status: 'recent' })
  }

  const user = Deno.env.get('SMTP_USER')
  const pass = Deno.env.get('SMTP_PASS')
  if (!user || !pass) return json({ status: 'not-configured' })

  const { data: members } = test
    ? { data: [{ email: caller.user.email }] }
    : await admin.from('members').select('email, role').in('role', ['admin', 'staff'])
  const to = [...new Set((members ?? []).map((m) => String(m.email ?? '').trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))]
  if (!to.length) return json({ status: 'sent', count: 0 })

  const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
  const settings = (meta?.data ?? {}) as Record<string, unknown>
  const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Your church'
  const url = typeof settings.appUrl === 'string' && /^https:\/\//.test(settings.appUrl) ? settings.appUrl : DEFAULT_APP_URL

  const html = `<div style="margin:0;padding:12px 8px;background:#f3efe9;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#17130f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td style="background:#17130f;padding:14px 20px;color:#ffffff;font-size:13px;line-height:1.3;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">${esc(church)}</td></tr>
<tr><td style="padding:22px 20px 20px;">
<p style="margin:0 0 6px;font-size:11px;line-height:1.3;letter-spacing:1px;text-transform:uppercase;color:#857a6c;font-weight:bold;">Announcement</p>
<h1 style="margin:0 0 10px;font-size:22px;line-height:1.2;color:#17130f;">${esc(title)}</h1>
${message ? `<p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#3a332b;white-space:pre-wrap;">${esc(message)}</p>` : ''}
<a href="${esc(url)}" style="display:block;background:#a4541f;color:#ffffff;text-decoration:none;text-align:center;font-size:16px;font-weight:bold;padding:14px 16px;border-radius:10px;">Open the choir planner</a>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#857a6c;">You are receiving this because you are a member of the ${esc(church)} choir planner.</p>
</td></tr></table></div>`
  const text = [title, message, `Open the choir planner: ${url}`, `— ${church}`].filter(Boolean).join('\n\n')

  try {
    const mailer = nodemailer.createTransport({ host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
    // One message, everyone in Bcc, so members do not see each other's addresses.
    await mailer.sendMail({ from: `"${church.replace(/["\r\n]/g, '')}" <${user}>`, ...(test ? { to } : { to: user, bcc: to }), subject: `${test ? '[Test] ' : ''}${church}: ${title}`, html, text })
  } catch (e) {
    console.error('announcement email failed', e)
    return json({ status: 'refused' })
  }
  if (test) return json({ status: 'sent', count: 1, test: true })
  await admin.from('records').upsert({ collection: 'meta', id: `emailed-${id}`, data: { at: new Date().toISOString(), count: to.length }, deleted: false })
  return json({ status: 'sent', count: to.length })
})
