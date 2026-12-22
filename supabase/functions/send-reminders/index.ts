import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'

// Sends the two serving emails. Runs every hour (pg_cron) and right after an admin schedules someone.
//   1. Request:  "you've been asked to serve", once, as soon as a person is put on a plan.
//   2. Reminder: once, 24 hours before the service, to everyone who has not declined.
//   3. Practice: once, 24 hours before each rehearsal on the calendar, to every active person.
// Emails go to the address on the person's entry in People.
//
// Secrets (Supabase dashboard -> Edge Functions -> Secrets):
//   SMTP_USER, SMTP_PASS   a Gmail address and its app password
//   SMTP_HOST              optional, defaults to smtp.gmail.com
//
// Only the hourly job (which sends a private key kept in the database) or a signed-in administrator
// can trigger it; anyone else is turned away. It only ever sends what is due and not yet sent.
// { "test": true } with an admin's sign-in sends that admin one sample email instead.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** Compares two strings without revealing, through timing, how much of them matched. */
function same(a: string, b: string) {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const DEFAULT_APP_URL = 'https://church-planner.github.io/'
type Rec = Record<string, unknown>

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

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const clock = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

interface Mail {
  church: string
  heading: string
  intro: string
  details: [string, string][]
  button: string
  url: string
  note: string
}

/** One branded layout shared by every serving email, with a plain-text twin for simple mail apps. */
function compose(m: Mail) {
  // Label above value, one per line: two columns wrap badly on a phone.
  const rows = m.details
    .map(
      ([k, v], i) =>
        `<tr><td style="padding:${i ? 10 : 0}px 0 10px;${i ? 'border-top:1px solid #e6dfd5;' : ''}"><div style="font-size:11px;line-height:1.3;letter-spacing:1px;text-transform:uppercase;font-weight:bold;color:#857a6c;">${esc(k)}</div><div style="margin-top:2px;font-size:16px;line-height:1.35;font-weight:bold;color:#17130f;">${esc(v)}</div></td></tr>`,
    )
    .join('')
  const html = `<div style="margin:0;padding:12px 8px;background:#f3efe9;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#17130f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td style="background:#17130f;padding:14px 20px;color:#ffffff;font-size:13px;line-height:1.3;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">${esc(m.church)}</td></tr>
<tr><td style="padding:22px 20px 20px;">
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.2;color:#17130f;">${esc(m.heading)}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#5c5348;">${esc(m.intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr><td style="background:#f7f3ee;border-radius:12px;padding:14px 16px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr></table>
<a href="${esc(m.url)}" style="display:block;background:#a4541f;color:#ffffff;text-decoration:none;text-align:center;font-size:16px;font-weight:bold;padding:14px 16px;border-radius:10px;">${esc(m.button)}</a>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#857a6c;">${esc(m.note)}</p>
</td></tr></table></div>`
  const text = [m.heading, m.intro, m.details.map(([k, v]) => `${k}: ${v}`).join('\n'), `${m.button}: ${m.url}`, m.note, `— ${m.church}`].join('\n\n')
  return { html, text }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const body = (await req.json().catch(() => ({}))) as { test?: boolean }

  // Who is calling? The hourly job proves itself with the private key; a person with their sign-in.
  const { data: key } = await admin.from('app_secrets').select('value').eq('name', 'cron').maybeSingle()
  const isCron = same(req.headers.get('x-cron-secret') ?? '', String(key?.value ?? ''))
  let caller: { id: string; email?: string } | null = null
  if (!isCron) {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data } = await admin.auth.getUser(token)
    if (!data?.user) return json({ error: 'Please sign in again.' }, 401)
    const { data: me } = await admin.from('members').select('role').eq('user_id', data.user.id).maybeSingle()
    if (me?.role !== 'admin') return json({ error: 'Only an administrator can do this.' }, 403)
    caller = { id: data.user.id, email: data.user.email }
  }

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

  const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
  const settings = (meta?.data ?? {}) as Rec
  const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Your church'
  const tz = typeof settings.timezone === 'string' && settings.timezone ? settings.timezone : 'UTC'
  const appUrl = typeof settings.appUrl === 'string' && settings.appUrl ? settings.appUrl : DEFAULT_APP_URL
  const from = `"${church.replace(/"/g, '')}" <${smtpUser}>`

  if (body.test) {
    if (!caller?.email) return json({ error: 'Please sign in again.' }, 401)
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
      const sample = compose({
        church,
        heading: "You've been asked to serve",
        intro: 'Hello, this is a sample of the email people receive when they are scheduled. Nobody else received it.',
        details: [['Service', 'Sunday Service'], ['When', 'Sunday, January 3 at 9:00 AM'], ['Meeting time', '8:25 AM (please arrive by then)'], ['Your role', 'Choir · Soprano']],
        button: 'Accept or decline',
        url: appUrl,
        note: 'Reminders follow automatically 24 hours before each service and each practice.',
      })
      await mailer.sendMail({ from, to: caller.email, subject: `Sample: you've been asked to serve at ${church}`, ...sample })
    } catch (e) {
      return json({ error: `The mail server refused the message: ${(e as Error).message}` }, 400)
    }
    return json({ status: 'sent', to: caller.email })
  }

  if (settings.reminders === false && settings.practiceReminders === false) return json({ status: 'off' })
  if (!mailer) return json({ status: 'no-mailer' })

  const [{ data: plans }, { data: people }, { data: teams }, { data: sentRows }, { data: events }] = await Promise.all([
    admin.from('records').select('data').eq('collection', 'plans').eq('deleted', false),
    admin.from('records').select('data').eq('collection', 'people').eq('deleted', false),
    admin.from('records').select('data').eq('collection', 'teams').eq('deleted', false),
    admin.from('reminders_sent').select('assignment_id, plan_start'),
    admin.from('records').select('data').eq('collection', 'events').eq('deleted', false),
  ])
  const byId = new Map((people ?? []).map((r) => [(r.data as Rec).id as string, r.data as Rec]))
  const teamName = new Map((teams ?? []).map((r) => [(r.data as Rec).id as string, String((r.data as Rec).name ?? '')]))
  const sent = new Set((sentRows ?? []).map((r) => `${r.assignment_id}|${r.plan_start}`))

  const now = Date.now()
  const counts = { requests: 0, reminders: 0, practices: 0, noEmail: 0, failed: 0 }
  const validEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !/@(example\.(com|org|net)|.*\.(test|invalid))$/i.test(email)

  // New requests are gathered per person, so someone put on many services gets one email, not one per service.
  interface Ask { aId: string; planId: string; title: string; day: string; when: string; role: string; details: [string, string][]; url: string; date: string }
  const asks = new Map<string, { first: string; list: Ask[] }>()

  for (const row of settings.reminders === false ? [] : plans ?? []) {
    const plan = row.data as Rec
    const date = String(plan.date ?? '')
    const hasTime = /^\d{2}:\d{2}$/.test(String(plan.time ?? ''))
    const time = hasTime ? String(plan.time) : '09:00'
    const callTime = /^\d{2}:\d{2}$/.test(String(plan.callTime ?? '')) ? String(plan.callTime) : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const untilStart = zonedToUtc(date, time, tz) - now
    if (untilStart <= 0) continue
    const soon = untilStart <= 24 * 3600000

    const planStart = `${date} ${time}`
    const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
    const when = hasTime ? `${day} at ${clock(time)}` : `${day}, time to be confirmed`
    const url = `${appUrl}#/services/${plan.id}`

    for (const a of (plan.assignments ?? []) as Rec[]) {
      if (a.status === 'declined') continue
      // A request goes out once per assignment; a reminder once per assignment and start time.
      const kind = soon && !sent.has(`${a.id}|${planStart}`) ? 'reminder' : a.status === 'pending' && !sent.has(`${a.id}|request`) ? 'request' : ''
      if (!kind) continue
      const person = byId.get(String(a.personId))
      const email = String(person?.email ?? '').trim()
      // Skip missing addresses and the made-up ones in the sample church.
      if (!person || !validEmail(email)) {
        counts.noEmail++
        continue
      }
      const first = String(person.firstName ?? '').trim() || 'there'
      const role = [teamName.get(String(a.teamId)), a.position].filter(Boolean).join(' · ')
      const details: [string, string][] = [['Service', String(plan.title ?? 'Service')], ['When', when]]
      if (callTime) details.push(['Meeting time', `${clock(callTime)} (please arrive by then)`])
      details.push(['Your role', role])
      if (kind === 'request') {
        const box = asks.get(email) ?? { first, list: [] }
        box.list.push({ aId: String(a.id), planId: String(plan.id), title: String(plan.title ?? 'Service'), day, when, role, details, url, date: `${date} ${time}` })
        asks.set(email, box)
        continue
      }
      const mail = compose({
        church,
        heading: 'You are serving tomorrow',
        intro:
          a.status === 'pending'
            ? `Hello ${first}, this is a reminder about a serving request you have not answered yet. Please accept or decline so your leader can plan.`
            : `Hello ${first}, this is a friendly reminder that you are serving within the next 24 hours. Thank you for being part of the team.`,
        details,
        button: a.status === 'pending' ? 'Accept or decline' : 'View the service plan',
        url,
        note: 'If you can no longer make it, please decline in the app so your leader knows.',
      })
      const subject = `Reminder: ${plan.title}, ${when}`
      try {
        await mailer.sendMail({ from, to: email, subject, ...mail })
      } catch (e) {
        console.error('reminder failed', a.id, (e as Error).message)
        counts.failed++
        continue
      }
      counts.reminders++
      // A reminder covers the request too: no point asking again after reminding.
      const mark = { assignment_id: String(a.id), plan_id: String(plan.id), plan_start: planStart, channel: 'email' }
      await admin.from('reminders_sent').upsert([mark, { ...mark, plan_start: 'request' }])
    }
  }

  for (const [email, { first, list }] of asks) {
    list.sort((x, y) => x.date.localeCompare(y.date))
    const one = list.length === 1 ? list[0] : null
    const mail = one
      ? compose({
          church,
          heading: "You've been asked to serve",
          intro: `Hello ${first}, you have been scheduled to serve at ${church}. Please let us know whether you are available.`,
          details: one.details,
          button: 'Accept or decline',
          url: one.url,
          note: 'Sign in with this email address to respond. Accepting adds the service to your calendar, and you can still decline later if your plans change.',
        })
      : compose({
          church,
          heading: `You've been asked to serve at ${list.length} services`,
          intro: `Hello ${first}, you have been scheduled to serve at ${church} on the dates below. Please let us know which ones you are available for.`,
          details: list.map((x) => [new Date(`${x.date.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }), [x.title, x.role].filter(Boolean).join(' · ')] as [string, string]),
          button: 'Answer in the app',
          url: `${appUrl}#/services/mine`,
          note: 'Sign in with this email address. My schedule lists every request, with Accept all or an answer for each one. You can still decline later if your plans change.',
        })
    const subject = one ? `You've been asked to serve: ${one.title}, ${one.day}` : `You've been asked to serve at ${list.length} services`
    try {
      await mailer.sendMail({ from, to: email, subject, ...mail })
    } catch (e) {
      console.error('request failed', email.replace(/^[^@]*/, '…'), (e as Error).message)
      counts.failed += list.length
      continue
    }
    counts.requests += list.length
    await admin.from('reminders_sent').upsert(list.map((x) => ({ assignment_id: x.aId, plan_id: x.planId, plan_start: 'request', channel: 'email' })))
  }

  // Practices: every rehearsal on the calendar, 24 hours ahead, to everyone who is not inactive.
  if (settings.practiceReminders !== false) {
    for (const row of events ?? []) {
      const ev = row.data as Rec
      const title = String(ev.title ?? '')
      const date = String(ev.date ?? '')
      if (!/rehears|r[ée]p[ée]t|practi[cs]e/i.test(title) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      const hasTime = /^\d{2}:\d{2}$/.test(String(ev.start ?? ''))
      const time = hasTime ? String(ev.start) : '09:00'
      const until = zonedToUtc(date, time, tz) - now
      if (until <= 0 || until > 24 * 3600000) continue
      const start = `${date} ${time}`
      const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
      const end = /^\d{2}:\d{2}$/.test(String(ev.end ?? '')) ? ` to ${clock(String(ev.end))}` : ''
      const when = hasTime ? `${day} at ${clock(time)}${end}` : `${day}, time to be confirmed`
      for (const person of byId.values()) {
        if (person.status === 'inactive') continue
        const mark = `event:${ev.id}:${person.id}`
        if (sent.has(`${mark}|${start}`)) continue
        // Someone who marked the day as unavailable is not expected.
        if (Array.isArray(person.unavailable) && person.unavailable.includes(date)) continue
        const email = String(person.email ?? '').trim()
        if (!validEmail(email)) {
          counts.noEmail++
          continue
        }
        const first = String(person.firstName ?? '').trim() || 'there'
        const details: [string, string][] = [['Practice', title], ['When', when]]
        if (String(ev.room ?? '').trim()) details.push(['Where', String(ev.room).trim()])
        if (String(ev.description ?? '').trim()) details.push(['Note', String(ev.description).trim().slice(0, 300)])
        const mail = compose({
          church,
          heading: 'Practice tomorrow',
          intro: `Hello ${first}, this is a friendly reminder that the choir practises within the next 24 hours. Please listen to the songs before you come.`,
          details,
          button: 'See the songs to practise',
          url: `${appUrl}#/songs`,
          note: 'If you cannot make it, please tell your leader.',
        })
        try {
          await mailer.sendMail({ from, to: email, subject: `Reminder: ${title}, ${when}`, ...mail })
        } catch (e) {
          console.error('practice failed', mark, (e as Error).message)
          counts.failed++
          continue
        }
        counts.practices++
        await admin.from('reminders_sent').upsert([{ assignment_id: mark, plan_id: String(ev.id), plan_start: start, channel: 'email' }])
      }
    }
  }
  return json({ status: 'ok', ...counts })
})
