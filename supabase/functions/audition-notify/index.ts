import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'

// Emails the administrators about audition requests they have not been told about yet.
// The public form calls this right after a request is saved. It takes no input and needs no
// sign-in: it only ever reports rows the database already holds and marks them as reported,
// so calling it again sends nothing.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const DEFAULT_APP_URL = 'https://church-planner.github.io/'
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Claim the unreported rows first, so two calls at once cannot both email about the same one.
  const { data: rows } = await admin
    .from('auditions')
    .update({ notified_at: new Date().toISOString() })
    .is('notified_at', null)
    .select('first_name, last_name, voice, instrument')
  if (!rows?.length) return json({ status: 'nothing' })

  const user = Deno.env.get('SMTP_USER')
  const pass = Deno.env.get('SMTP_PASS')
  if (!user || !pass) return json({ status: 'no-mailer' })

  const { data: admins } = await admin.from('members').select('email').eq('role', 'admin')
  const to = [...new Set((admins ?? []).map((m) => String(m.email ?? '').trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))]
  if (!to.length) return json({ status: 'no-admins' })

  const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
  const settings = (meta?.data ?? {}) as Record<string, unknown>
  const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Your church'
  const appUrl = typeof settings.appUrl === 'string' && /^https:\/\//.test(settings.appUrl) ? settings.appUrl : DEFAULT_APP_URL
  const url = `${appUrl}#/auditions`

  const name = (r: Record<string, unknown>) => `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim()
  const what = (r: Record<string, unknown>) => [r.voice, r.instrument].filter(Boolean).join(' · ') || 'No voice or instrument given'
  const heading = rows.length === 1 ? 'New audition request' : `${rows.length} new audition requests`
  const list = rows
    .map(
      (r, i) =>
        `<tr><td style="padding:${i ? 10 : 0}px 0 10px;${i ? 'border-top:1px solid #e6dfd5;' : ''}"><div style="font-size:16px;line-height:1.35;font-weight:bold;color:#17130f;">${esc(name(r))}</div><div style="margin-top:2px;font-size:14px;line-height:1.4;color:#5c5348;">${esc(what(r))}</div></td></tr>`,
    )
    .join('')
  const html = `<div style="margin:0;padding:12px 8px;background:#f3efe9;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#17130f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td style="background:#17130f;padding:14px 20px;color:#ffffff;font-size:13px;line-height:1.3;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">${esc(church)}</td></tr>
<tr><td style="padding:22px 20px 20px;">
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.2;color:#17130f;">${heading}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#5c5348;">Someone asked to join the choir through the audition form.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr><td style="background:#f7f3ee;border-radius:12px;padding:14px 16px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${list}</table></td></tr></table>
<a href="${esc(url)}" style="display:block;background:#a4541f;color:#ffffff;text-decoration:none;text-align:center;font-size:16px;font-weight:bold;padding:14px 16px;border-radius:10px;">See the request</a>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#857a6c;">You are receiving this because you are an administrator of the ${esc(church)} choir planner.</p>
</td></tr></table></div>`
  const text = [heading, rows.map((r) => `${name(r)} (${what(r)})`).join('\n'), `See the request: ${url}`, `— ${church}`].join('\n\n')

  try {
    const mailer = nodemailer.createTransport({ host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
    await mailer.sendMail({ from: `"${church.replace(/["\r\n]/g, '')}" <${user}>`, to: user, bcc: to, subject: `${heading}: ${rows.map(name).join(', ').slice(0, 80)}`, html, text })
  } catch (e) {
    console.error('audition email failed', (e as Error).message)
    return json({ status: 'refused' })
  }
  return json({ status: 'sent', count: rows.length })
})
