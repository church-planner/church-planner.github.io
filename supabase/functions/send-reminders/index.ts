import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'

// Runs every hour (pg_cron). For each service starting within the next 24 hours it reminds
// everyone on the schedule who has not declined: by email when their directory entry has an
// email, otherwise by text message when it has a phone number. Each person is reminded once.
//
// Secrets (Supabase dashboard -> Edge Functions -> Secrets):
//   SMTP_USER, SMTP_PASS          required for email (a Gmail address and its app password)
//   SMTP_HOST                     optional, defaults to smtp.gmail.com
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM   optional, paid, enables text messages
//
// Calling it by hand is harmless: it only sends reminders that are due and not yet sent.
// { "test": true } with an admin's sign-in sends that admin one test email instead.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** Milliseconds since epoch for a wall-clock date and time in the given time zone. */
function zonedToUtc(date: string, time: string, tz: string): number {
  const guess = new Date(`${date}T${time}:00Z`)
  try {
    const inZone = new Date(guess.toLocaleString('en-US', { timeZone: tz })).getTime()
    const inUtc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' })).getTime()
    return guess.getTime() - (inZone - inUtc)
  } catch {
    return guess.getTime()
  }
}

type Rec = Record<string, unknown>

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const body = (await req.json().catch(() => ({}))) as { test?: boolean }

  const smtpUser = Deno.env.get('SMTP_USER')
  const smtpPass = Deno.env.get('SMTP_PASS')
  const mailer =
    smtpUser && smtpPass
      ? nodemailer.createTransport({
          host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com',
          port: 465,
          secure: true,
          auth: { user: smtpUser, pass: smtpPass },
        })
      : null
  const sid = Deno.env.get('TWILIO_ACCOUNT_SID')
  const twilioToken = Deno.env.get('TWILIO_AUTH_TOKEN')
  const twilioFrom = Deno.env.get('TWILIO_FROM')
  const canText = Boolean(sid && twilioToken && twilioFrom)

  const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
  const settings = (meta?.data ?? {}) as Rec
  const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Your church'
  const tz = typeof settings.timezone === 'string' && settings.timezone ? settings.timezone : 'UTC'
  const appUrl = typeof settings.appUrl === 'string' ? settings.appUrl : ''
  const from = `"${church.replace(/"/g, '')}" <${smtpUser}>`

  if (body.test) {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: caller } = await admin.auth.getUser(token)
    if (!caller?.user) return json({ error: 'Please sign in again.' }, 401)
    const { data: me } = await admin.from('members').select('role').eq('user_id', caller.user.id).maybeSingle()
    if (me?.role !== 'admin') return json({ error: 'Only an administrator can do this.' }, 403)
    if (!mailer) {
      // Say exactly which secret is missing, and list near-miss names (never values) so a typo is easy to spot.
      const missing = [!smtpUser && 'SMTP_USER', !smtpPass && 'SMTP_PASS'].filter(Boolean).join(' and ')
      const similar = Object.keys(Deno.env.toObject()).filter((k) => /smtp|mail|gmail|pass|user/i.test(k) && k !== 'SMTP_USER' && k !== 'SMTP_PASS')
      const hint = similar.length
        ? ` Secrets with similar names exist (${similar.join(', ')}): the names must be exactly SMTP_USER and SMTP_PASS, in capitals.`
        : ' No similar secrets were found, so nothing has been saved under Edge Functions > Secrets yet. (The SMTP settings under Authentication are a different place and do not count.)'
      return json({ error: `Email sending is not set up yet. Missing secret: ${missing}.${hint}` }, 400)
    }
    try {
      await mailer.sendMail({
        from,
        to: caller.user.email,
        subject: `Test reminder from ${church}`,
        text: `This is a test. Reminders are working and will be sent 24 hours before each service (time zone: ${tz}).`,
      })
    } catch (e) {
      return json({ error: `The mail server refused the message: ${(e as Error).message}` }, 400)
    }
    return json({ status: 'sent', to: caller.user.email, textMessages: canText })
  }

  if (settings.reminders === false) return json({ status: 'off' })

  const [{ data: plans }, { data: people }, { data: sentRows }] = await Promise.all([
    admin.from('records').select('data').eq('collection', 'plans').eq('deleted', false),
    admin.from('records').select('data').eq('collection', 'people').eq('deleted', false),
    admin.from('reminders_sent').select('assignment_id, plan_start').gte('sent_at', new Date(Date.now() - 4 * 86400000).toISOString()),
  ])
  const byId = new Map((people ?? []).map((r) => [(r.data as Rec).id as string, r.data as Rec]))
  const sent = new Set((sentRows ?? []).map((r) => `${r.assignment_id}|${r.plan_start}`))

  const now = Date.now()
  const counts = { email: 0, text: 0, noContact: 0, failed: 0 }

  for (const row of plans ?? []) {
    const plan = row.data as Rec
    const date = String(plan.date ?? '')
    const time = String(plan.time || '09:00')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const untilStart = zonedToUtc(date, time, tz) - now
    if (untilStart <= 0 || untilStart > 24 * 3600000) continue

    const planStart = `${date} ${time}`
    const when = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })

    for (const a of (plan.assignments ?? []) as Rec[]) {
      if (a.status === 'declined' || sent.has(`${a.id}|${planStart}`)) continue
      const person = byId.get(String(a.personId))
      if (!person) continue
      const email = String(person.email ?? '').trim()
      const phone = String(person.phone ?? '').trim()
      const first = String(person.firstName ?? '').trim()
      const lines = [
        `Hi ${first || 'there'},`,
        `This is a reminder that you are serving as ${a.position} at ${plan.title} on ${when} at ${time}.`,
        a.status === 'pending' ? 'You have not responded yet. Please accept or decline in the app.' : "If you can no longer make it, please decline in the app so your leader knows.",
        appUrl,
        `— ${church}`,
      ].filter(Boolean)

      let channel = ''
      try {
        if (email && mailer) {
          await mailer.sendMail({ from, to: email, subject: `Reminder: ${plan.title}, ${when} at ${time}`, text: lines.join('\n\n') })
          channel = 'email'
        } else if (phone.startsWith('+') && canText) {
          const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
            method: 'POST',
            headers: { Authorization: 'Basic ' + btoa(`${sid}:${twilioToken}`), 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ To: '+' + phone.replace(/\D/g, ''), From: twilioFrom!, Body: `${church}: reminder, you serve as ${a.position} at ${plan.title}, ${when} ${time}.` }),
          })
          if (!res.ok) throw new Error(`Twilio ${res.status}`)
          channel = 'text'
        }
      } catch (e) {
        console.error('reminder failed', a.id, (e as Error).message)
        counts.failed++
        continue
      }
      if (!channel) {
        counts.noContact++
        continue
      }
      counts[channel as 'email' | 'text']++
      await admin.from('reminders_sent').upsert({ assignment_id: String(a.id), plan_id: String(plan.id), plan_start: planStart, channel })
    }
  }
  return json({ status: 'ok', ...counts })
})
