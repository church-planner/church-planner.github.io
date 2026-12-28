import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6'
import { leader, rotate, type Input, type Plan as RotaPlan } from '../_shared/rotation.ts'

// The serving emails. Runs every hour and at the exact minutes in public.mail_jobs (pg_cron),
// and right after an admin schedules someone.
//   1. Days away: when the "blockout" job is due (the third Friday of the month): asks everyone
//                 which days they cannot serve next month. A "nudge" follows a day later.
//   2. Request:   "you've been asked to serve", one email per person however many services. It goes
//                 to everyone put on a plan, whether or not they answered the days-away email; they
//                 accept or decline themselves. Only the month still being prepared waits, until the
//                 "rotation" job is due (48 hours after the days-away email), which fills its Sundays.
//   3. Two days:  a reminder 48 hours before each service to everyone on it who has not declined,
//                 accepted or not (the "remind" job; switch it off by pausing that job).
//   4. The week:  one email a week (the "weekly" job, Monday 7 PM) with every service the person is
//                 on in the next seven days, the time to arrive, and every rehearsal.
// Atomically claim and persist each job's recipient list before starting SMTP.
// Emails go to the address on the person's entry in People.
//
// Secrets (Supabase dashboard -> Edge Functions -> Secrets):
//   SMTP_USER, SMTP_PASS   a Gmail address and its app password
//   SMTP_HOST              optional, defaults to smtp.gmail.com
//
// Only the scheduled job (which sends a private key kept in the database) or a signed-in administrator
// can trigger it; anyone else is turned away.
//   { "test": true }          sends the calling admin one sample email
//   { "dry": "blockout" | "requests" | "remind" | "weekly" }  sends nothing: returns who would get that email
//                             and what the calling admin's own copy looks like
//   { "rotate": true }        fills the month's Sunday rotation now (no email)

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
type Rows = [string, string][]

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

const okDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const okTime = (v: unknown): v is string => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)
const clock = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const dayName = (date: string, long = false) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric', timeZone: 'UTC' })
const isRehearsal = (title: string) => /rehears|r[ée]p[ée]t|practi[cs]e/i.test(title)

interface Mail {
  church: string
  logo: string
  heading: string
  intro: string
  details: Rows
  /** A second list under its own small title. */
  more?: { title: string; rows: Rows }
  button: string
  url: string
  note: string
}

/** One branded layout shared by every serving email, with a plain-text twin for simple mail apps. */
function compose(m: Mail) {
  // Label above value, one per line: two columns wrap badly on a phone.
  const list = (rows: Rows) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr><td style="background:#f7f3ee;border-radius:12px;padding:14px 16px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows
      .map(
        ([k, v], i) =>
          `<tr><td style="padding:${i ? 10 : 0}px 0 10px;${i ? 'border-top:1px solid #e6dfd5;' : ''}"><div style="font-size:11px;line-height:1.3;letter-spacing:1px;text-transform:uppercase;font-weight:bold;color:#857a6c;">${esc(k)}</div><div style="margin-top:2px;font-size:16px;line-height:1.35;font-weight:bold;color:#17130f;">${esc(v)}</div></td></tr>`,
      )
      .join('')}</table></td></tr></table>`
  const more = m.more?.rows.length
    ? `<p style="margin:0 0 8px;font-size:13px;line-height:1.3;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#17130f;">${esc(m.more.title)}</p>${list(m.more.rows)}`
    : ''
  const html = `<div style="margin:0;padding:12px 8px;background:#f3efe9;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#17130f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td align="center" style="background:#ffffff;padding:18px 20px 14px;border-bottom:1px solid #e6dfd5;"><img src="${esc(m.logo)}" width="168" alt="${esc(m.church)}" style="display:block;width:168px;max-width:60%;height:auto;border:0;margin:0 auto;color:#17130f;font-size:14px;font-weight:bold;"></td></tr>
<tr><td style="padding:22px 20px 20px;">
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.2;color:#17130f;">${esc(m.heading)}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#5c5348;">${esc(m.intro)}</p>
${m.details.length ? list(m.details) : ''}${more}
<a href="${esc(m.url)}" style="display:block;background:#a4541f;color:#ffffff;text-decoration:none;text-align:center;font-size:16px;font-weight:bold;padding:14px 16px;border-radius:10px;">${esc(m.button)}</a>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#857a6c;">${esc(m.note)}</p>
</td></tr></table></div>`
  const plain = (rows: Rows) => rows.map(([k, v]) => `${k}: ${v}`).join('\n')
  const text = [m.heading, m.intro, plain(m.details), m.more?.rows.length ? `${m.more.title}\n${plain(m.more.rows)}` : '', `${m.button}: ${m.url}`, m.note, `— ${m.church}`]
    .filter(Boolean)
    .join('\n\n')
  return { html, text }
}

interface Out { kind: string; batch: string; to: string; first: string; subject: string; html: string; text: string; marks?: { assignment_id: string; plan_id: string; plan_start: string; channel: string }[] }

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const body = (await req.json().catch(() => ({}))) as { test?: boolean; dry?: string; rotate?: boolean }

  // Who is calling? The scheduled job proves itself with the private key; a person with their sign-in.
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

  const { data: meta, error: metaError } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
  if(metaError)return json({error:'Settings unavailable'},503)
  const settings = (meta?.data ?? {}) as Rec
  const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName.replace(/\s+/g, ' ').trim() : 'Your church'
  const tz = typeof settings.timezone === 'string' && settings.timezone ? settings.timezone : 'UTC'
  const appUrl = typeof settings.appUrl === 'string' && settings.appUrl ? settings.appUrl : DEFAULT_APP_URL
  const logo = `${appUrl}logo.png`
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
        logo,
        heading: "You've been asked to serve",
        intro: 'Hello, this is a sample of the email people receive when they are scheduled. Nobody else received it.',
        details: [['Service', 'Sunday Service'], ['When', 'Sunday, January 3 at 9:00 AM'], ['Meeting time', '8:25 AM (please arrive by then)'], ['Your role', 'Choir · Soprano']],
        button: 'Accept or decline',
        url: appUrl,
        note: 'One email follows each Monday evening with the whole week: services, rehearsals and the time to arrive.',
      })
      await mailer.sendMail({ from, to: caller.email, subject: `Sample: you've been asked to serve at ${church}`, ...sample })
    } catch (e) {
      return json({ error: `The mail server refused the message: ${(e as Error).message}` }, 400)
    }
    return json({ status: 'sent', to: caller.email })
  }

  if (caller && body.dry !== undefined && !['requests','weekly','blockout','nudge','remind'].includes(String(body.dry)))
    return json({error:'Unknown preview'},400)
  const dry = caller && typeof body.dry === 'string' ? body.dry : ''
  const snapshot = new Date(Date.now()).toISOString()
  const reads = await Promise.all([
    admin.from('records').select('data,version').eq('collection', 'plans').eq('deleted', false),
    admin.from('records').select('data,version').eq('collection', 'people').eq('deleted', false),
    admin.from('records').select('data').eq('collection', 'teams').eq('deleted', false),
    admin.from('records').select('data').eq('collection', 'groups').eq('deleted', false),
    admin.from('records').select('data').eq('collection', 'events').eq('deleted', false),
    admin.from('upcoming_request_receipts').select('assignment_id'),
    admin.from('mail_jobs').select('name, due, done, params, paused'),
    admin.from('mail_attempts').select('job,batch,recipient').in('state',['queued','retry']).gt('started',new Date(Date.now()-86400000).toISOString()),
    admin.from('current_month_replies').select('person_id,period').gte('period',new Date(Date.now()-7*3600000).toISOString().slice(0,7)),
  ] as const)
  if (reads.some(r => r.error || (r.data?.length??0)>=1000)) return json({error:'Could not load the complete mail schedule.'},503)
  if (!dry && !body.rotate && !mailer) return json({status:'no-mailer'},503)
  const [{ data: planRows }, { data: peopleRows }, { data: teamRows }, { data: groupRows }, { data: eventRows }, { data: sentRows }, { data: jobs }, { data: retries }, {data: replies}] = reads
  let plans = (planRows ?? []).map((r) => r.data as Rec)
  const people = (peopleRows ?? []).map((r) => r.data as Rec)
  const teams = (teamRows ?? []).map((r) => r.data as Rec)
  const events = (eventRows ?? []).map((r) => r.data as Rec)
  const byId = new Map(people.map((p) => [String(p.id), p]))
  const teamName = new Map(teams.map((t) => [String(t.id), String(t.name ?? '')]))
  const asked = new Set<string>((sentRows ?? []).map((r) => String(r.assignment_id)))
  const job = (name: string) => (jobs ?? []).find((j) => j.name === name)
  // No schedule row (or the table cannot be read): hold everything rather than send by mistake.
  const requestsOn = !!job('requests') && !job('requests')?.paused
  // The month being prepared waits for its rotation; later months wait for theirs. Everything sooner is open.
  let rotationDone = !job('rotation') || (!!job('rotation')?.done && !job('rotation')?.paused)
  const held = (date: string) => {
    const m = jobMonth('rotation')
    return !!m && (date.slice(0, 7) > m || (date.slice(0, 7) === m && !rotationDone))
  }
  const replied = (id:string,month:string) => leader(id) || (replies??[]).some(r=>r.person_id===id && r.period===month)
  const due = (kind:string) => {
    const j=job(kind)
    return !!j && !j.paused && !j.done && Date.parse(j.due)<=Date.now()
  }
  const now = Date.now()
  const counts = { daysAway: 0, requests: 0, reminders: 0, weekly: 0, noEmail: 0, failed: 0 }
  const validEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !/@(example\.(com|org|net)|.*\.(test|invalid))$/i.test(email)
  const reachable = () =>
    people
      .filter((p) => p.status !== 'inactive')
      .map((p) => ({ p, email: String(p.email ?? '').trim().toLowerCase(), first: String(p.firstName ?? '').trim() || 'there' }))
      .filter((x) => validEmail(x.email) || (counts.noEmail++, false))
  const mine = (plan: Rec, personId: string) => ((plan.assignments ?? []) as Rec[]).filter((a) => a.personId === personId && a.status !== 'declined')
  const roleOf = (a: Rec) => {
    const team = teamName.get(String(a.teamId)) ?? ''
    // The rotation's microphones sit on the Vocals team; the microphone number says enough.
    return /^Mic \d$/.test(String(a.position)) ? String(a.position) : [team, a.position].filter(Boolean).join(' · ')
  }

  /** Everything one person has between two moments: the services they are on, those services' own
   *  rehearsals, and every rehearsal on the calendar. One row each, in order. */
  function agenda(person: Rec, fromMs: number, toMs: number): Rows {
    const out: { at: number; row: [string, string] }[] = []
    const away = Array.isArray(person.unavailable) ? (person.unavailable as string[]) : []
    const label = (date: string, start: unknown, end?: unknown) =>
      `${dayName(date)} · ${okTime(start) ? clock(start) + (okTime(end) && end > start ? ` to ${clock(end)}` : '') : 'time to be confirmed'}`
    for (const plan of settings.reminders === false ? [] : plans) {
      if (!okDate(plan.date)) continue
      if(away.includes(plan.date)) continue
      // Accepted or not: everyone who has not declined. Requests still waiting for their month are left out.
      const roles = mine(plan, String(person.id)).filter(a=>a.status==='confirmed' || (requestsOn && !held(plan.date)))
      if (!roles.length) continue
      const at = zonedToUtc(plan.date, okTime(plan.time) ? plan.time : '09:00', tz)
      if (at > fromMs && at <= toMs) {
        const bits = [String(plan.title ?? 'Service'), roles.map(roleOf).join(' + ')]
        if (okTime(plan.callTime)) bits.push(`arrive by ${clock(plan.callTime)}`)
        if (roles.some((a) => a.status === 'pending')) bits.push('please accept or decline')
        out.push({ at, row: [label(plan.date, plan.time, plan.endTime), bits.join(' · ')] })
      }
      for (const x of (Array.isArray(plan.times) ? plan.times : []) as Rec[]) {
        if (!okDate(x.date) || !okTime(x.start)) continue
        const t = zonedToUtc(x.date, x.start, tz)
        if (t <= fromMs || t > toMs) continue
        // Already on the calendar as an event: listed once, below.
        if (events.some((e) => e.date === x.date && e.start === x.start)) continue
        out.push({ at: t, row: [label(x.date, x.start, x.end), `${String(x.label ?? 'Rehearsal')} · for ${String(plan.title ?? 'the service')}`] })
      }
    }
    for (const ev of settings.practiceReminders === false ? [] : events) {
      if (!okDate(ev.date) || !isRehearsal(String(ev.title ?? '')) || away.includes(ev.date)) continue
      const at = zonedToUtc(ev.date, okTime(ev.start) ? ev.start : '09:00', tz)
      if (at <= fromMs || at > toMs) continue
      out.push({ at, row: [label(ev.date, ev.start, ev.end), [String(ev.title), String(ev.room ?? '').trim()].filter(Boolean).join(' · ')] })
    }
    return out.sort((a, b) => a.at - b.at).map((x) => x.row)
  }

  const outbox: Out[] = []
  const preview = (list: Out[]) => {
    const own = list.find((o) => o.to === String(caller?.email ?? '').toLowerCase()) ?? list[0]
    return json({ status: 'dry', nothingSent: true, recipients: list.map((o) => o.first), subject: own?.subject ?? '', text: own?.text ?? '', html: own?.html ?? '', shownFor: own?.first ?? '' })
  }

  // ---- The Sunday rotation: fills the month's Sunday services from who is free. ----
  async function fillRotation(month: string) {
    const changed = new Map<string, Rec>()
    // Everyone is scheduled, answered or not; they decline what they cannot do.
    const responses = people.map(p=>String(p.id))
    const input = { people, teams, groups: (groupRows ?? []).map((r) => r.data), plans } as unknown as Input
    const summary: Rec[] = []
    for (const { plan, open, rest, existing } of rotate(input, month, responses, false, asked)) {
      const old = plans.find((p) => p.id === plan.id)
      if (!existing || JSON.stringify(old?.assignments) !== JSON.stringify(plan.assignments) || old?.micTeam !== plan.micTeam) changed.set(plan.id, plan as unknown as Rec)
      summary.push({ date: plan.date, open, rest: rest.map((p) => p.firstName.trim()), on: (plan as RotaPlan).assignments.filter((a) => a.status !== 'declined').map((a) => `${a.position}: ${String(byId.get(a.personId)?.firstName ?? '?').trim()}`) })
    }
    if(changed.size) {
      const {error}=await admin.rpc('save_rotation',{
        expected_month:month,
        roster_versions:Object.fromEntries((peopleRows??[]).map(r=>[r.data.id,r.version])),
        changes:[...changed].map(([id,data])=>({data,base:planRows?.find(r=>r.data.id===id)?.version??null}))
      })
      if(error) throw Error(error.message)
    }
    plans = [...plans.filter((p) => !changed.has(String(p.id))), ...changed.values()]
    return summary
  }
  const jobMonth = (name: string) => {
    const m = String((job(name)?.params as Rec | undefined)?.month ?? '')
    return /^\d{4}-\d{2}$/.test(m) ? m : ''
  }

  if (caller && body.rotate) {
    const month = jobMonth('rotation')
    if(!due('rotation')&&!job('rotation')?.done)return json({error:'Wait for the availability deadline before applying the rotation.'},409)
    if (!month) return json({ error: 'No month is set on the rotation job.' }, 400)
    try {
      return json({ status: 'rotated', month, nothingSent: true, sundays: await fillRotation(month) })
    } catch (e) {
      return json({ error: (e as Error).message }, 400)
    }
  }

  // ---- 1. Days away: asks everyone, once, which days they cannot serve. ----
  const retryBatch = (kind: string, email: string) =>
    (retries ?? []).find(r => r.job === kind && r.recipient === email)?.batch
  const hasRetry = (kind: string) => !dry && !job(kind)?.paused && (retries ?? []).some(r => r.job === kind)
  for (const kind of ['blockout','nudge']) {
    if (dry ? dry!==kind : !due(kind) && !hasRetry(kind)) continue
    const blockoutParams=(job(kind)?.params??{}) as Rec
    if(kind==='nudge' && (job('blockout')?.paused || !job('blockout')?.done || Date.parse(job('rotation')?.due??'')<=now)) continue
    const dates = (Array.isArray(blockoutParams.dates) ? blockoutParams.dates : []).filter(okDate)
    const month = /^\d{4}-\d{2}$/.test(String(blockoutParams.month ?? '')) ? String(blockoutParams.month) : ''
    const rows: Rows = dates.map((d) => [dayName(d, true), plans.filter((p) => p.date === d).map((p) => String(p.title)).join(', ') || 'Service'])
    let monthName = ''
    if (month) {
      monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
      const sundays: number[] = []
      for (let d = new Date(`${month}-01T00:00:00Z`); d.toISOString().slice(0, 7) === month; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() === 0) sundays.push(d.getUTCDate())
      rows.push([monthName, `Every Sunday: ${sundays.slice(0, -1).join(', ')} and ${sundays[sundays.length - 1]}`])
    }
    // "This week" runs to the end of the coming Sunday, church time.
    const local = new Date(new Date(now).toLocaleString('en-US', { timeZone: tz }))
    const weekEnd = now + ((7 - local.getDay()) % 7) * 86400000 + (24 * 3600000 - (local.getHours() * 3600000 + local.getMinutes() * 60000))
    const next = job('rotation')
    const deadline = next && !next.done && jobMonth('rotation') === month ? new Date(next.due).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: tz }).replace(/,? /, ' at ') : ''
    const asked_days = [...dates.filter((d) => zonedToUtc(d, '23:59', tz) > now)]
    if (month) for (let d = new Date(`${month}-01T00:00:00Z`); d.toISOString().slice(0, 7) === month; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() === 0) asked_days.push(d.toISOString().slice(0, 10))
    for (const { p, email, first } of reachable()) {
      if(kind==='nudge' && replied(String(p.id),month)) continue
      // Away for every date being asked about (a whole month marked off): nothing to ask them.
      const off = Array.isArray(p.unavailable) ? (p.unavailable as string[]) : []
      if (asked_days.length && asked_days.every((d) => off.includes(d))) continue
      const mail = compose({
        church,
        logo,
        heading: 'Confirm your availability',
        intro: `Hello ${first}, we are preparing the schedule for the dates below. Open the app and save any day you cannot serve ${deadline ? `before ${deadline}` : 'as soon as you can'}. You will then be invited to each service, and you accept or decline each one yourself.`,
        details: rows,
        more: { title: 'This week', rows: agenda(p, now, weekEnd) },
        button: "Confirm availability",
        url: `${appUrl}#/services/mine`,
        note: 'Sign in with this email address. If you have never signed in, open the invitation email you received and choose a password, or choose "Forgot password" on the sign-in page.',
      })
      if (!dry && !due(kind) && !retryBatch(kind,email)) continue
      outbox.push({ kind, batch:String(job(kind)?.due), to: email, first, subject: `Which days can you not serve? ${[dates.length ? 'The holidays' : '', monthName].filter(Boolean).join(' and ')}`.trim(), ...mail })
    }
    if (dry) return preview(outbox)
    counts.daysAway = outbox.length
  }

  // ---- 2. Requests to serve. ----
  const release = job('rotation')
  if (!dry && release && !release.done && !release.paused && Date.parse(release.due) <= now && settings.reminders !== false) {
    try {
      const month = jobMonth('rotation')
      if (!month) throw Error('Missing month')
      await fillRotation(month)
      const claim = await admin.rpc('claim_mail_job', { job: 'rotation' })
      if (claim.error) throw Error(claim.error.message)
      rotationDone = true
    } catch {
      // Leave that month on hold. The next scheduled run can validate again.
      console.error('rotation failed; its month stays on hold')
    }
  }
  if (dry === 'requests' || (!dry && requestsOn && settings.reminders !== false)) {
    // Gathered per person, so someone put on many services gets one email, not one per service.
    interface Ask { ids: string[]; planId: string; title: string; day: string; roles: string[]; at: number; date: string; time: unknown; callTime: unknown; endTime: unknown }
    const asks = new Map<string, { first: string; list: Ask[] }>()
    for (const plan of plans) {
      if (!okDate(plan.date)) continue
      const at = zonedToUtc(plan.date, okTime(plan.time) ? plan.time : '23:59', tz)
      if (at <= now || held(plan.date)) continue
      for (const a of (plan.assignments ?? []) as Rec[]) {
        if (a.status !== 'pending' || asked.has(String(a.id))) continue
        const person = byId.get(String(a.personId))
        const email = String(person?.email ?? '').trim().toLowerCase()
        // Skip missing addresses and the made-up ones in the sample church.
        if (!person || person.status === 'inactive' || (Array.isArray(person.unavailable) && person.unavailable.includes(plan.date)) || !validEmail(email)) {
          counts.noEmail++
          continue
        }
        const box = asks.get(email) ?? { first: String(person.firstName ?? '').trim() || 'there', list: [] }
        // Two roles at one service are one line.
        let ask = box.list.find((x) => x.planId === String(plan.id))
        if (!ask) box.list.push((ask = { ids: [], planId: String(plan.id), title: String(plan.title ?? 'Service'), day: dayName(plan.date, true), roles: [], at, date: plan.date, time: plan.time, callTime: plan.callTime, endTime: plan.endTime }))
        ask.ids.push(String(a.id))
        ask.roles.push(roleOf(a))
        asks.set(email, box)
      }
    }
    const mark = outbox.length
    for (const [email, { first, list }] of asks) {
      list.sort((x, y) => x.at - y.at)
      const one = list.length === 1 ? list[0] : null
      const when = (x: Ask) => (okTime(x.time) ? `${x.day} at ${clock(x.time)}` : `${x.day}, time to be confirmed`)
      const mail = one
        ? compose({
            church,
            logo,
            heading: "You've been asked to serve",
            intro: `Hello ${first}, you have been scheduled to serve at ${church}. Please let us know whether you are available.`,
            details: [['Service', one.title], ['When', when(one)], ...(okTime(one.callTime) ? ([['Meeting time', `${clock(one.callTime)} (please arrive by then)`]] as Rows) : []), ['Your role', one.roles.join(' + ')]],
            button: 'Accept or decline',
            url: `${appUrl}#/services/${one.planId}`,
            note: 'Sign in with this email address to respond. Accepting adds the service to your calendar, and you can still decline later if your plans change.',
          })
        : compose({
            church,
            logo,
            heading: `You've been asked to serve at ${list.length} services`,
            intro: `Hello ${first}, you have been scheduled to serve at ${church} on the dates below. Please let us know which ones you are available for.`,
            details: list.map((x) => [`${dayName(x.date)} · ${okTime(x.time) ? clock(x.time) : 'time to be confirmed'}`, [x.title, x.roles.join(' + '), okTime(x.callTime) ? `arrive by ${clock(x.callTime)}` : ''].filter(Boolean).join(' · ')]),
            button: 'Answer in the app',
            url: `${appUrl}#/services/mine`,
            note: 'Sign in with this email address. My schedule lists every request, with Accept all or an answer for each one. You can still decline later if your plans change.',
          })
      outbox.push({
        kind: 'requests', batch: JSON.stringify(list.flatMap(x=>x.ids).sort()),
        to: email,
        first,
        subject: one ? `You've been asked to serve: ${one.title}, ${one.day}` : `You've been asked to serve at ${list.length} services`,
        ...mail,
        marks: list.flatMap((x) => x.ids.map((id) => ({ assignment_id: id, plan_id: x.planId, plan_start: 'request', channel: 'email' }))),
      })
    }
    if (dry) return preview(outbox)
    counts.requests = outbox.length - mark
  }

  // ---- 3. Two days before: everyone on the service who has not declined. ----
  if (dry === 'remind' || (!dry && !!job('remind') && !job('remind')?.paused && settings.reminders !== false)) {
    const mark = outbox.length
    for (const plan of plans) {
      if (!okDate(plan.date)) continue
      const at = zonedToUtc(plan.date, okTime(plan.time) ? plan.time : '09:00', tz)
      if (at <= now || at > now + 48 * 3600000) continue
      const roles = new Map<string, Rec[]>()
      for (const a of (plan.assignments ?? []) as Rec[]) {
        // Not yet invited (their month is still being prepared): nothing to remind them of.
        if (a.status === 'declined' || (a.status === 'pending' && held(plan.date))) continue
        roles.set(String(a.personId), [...(roles.get(String(a.personId)) ?? []), a])
      }
      const title = String(plan.title ?? 'Service')
      const extra: Rows = ((Array.isArray(plan.times) ? plan.times : []) as Rec[])
        .filter((x) => okDate(x.date) && okTime(x.start) && zonedToUtc(x.date as string, x.start as string, tz) > now)
        .map((x) => [String(x.label ?? 'Rehearsal'), `${dayName(x.date as string)} · ${clock(x.start as string)}${okTime(x.end) ? ` to ${clock(x.end)}` : ''}`])
      for (const [personId, list] of roles) {
        const person = byId.get(personId)
        const email = String(person?.email ?? '').trim().toLowerCase()
        if (!person || person.status === 'inactive' || (Array.isArray(person.unavailable) && person.unavailable.includes(plan.date)) || !validEmail(email)) continue
        const first = String(person.firstName ?? '').trim() || 'there'
        const waiting = list.some((a) => a.status === 'pending')
        const mail = compose({
          church,
          logo,
          heading: `Reminder: ${title}`,
          intro: `Hello ${first}, this is a reminder that you are on the team for ${title} at ${church}.${waiting ? ' You have not answered yet: please accept or decline in the app.' : ''}`,
          details: [['Service', title], ['When', okTime(plan.time) ? `${dayName(plan.date, true)} at ${clock(plan.time)}` : `${dayName(plan.date, true)}, time to be confirmed`], ...(okTime(plan.callTime) ? ([['Meeting time', `${clock(plan.callTime)} (please arrive by then)`]] as Rows) : []), ['Your role', list.map(roleOf).join(' + ')], ...extra],
          button: waiting ? 'Accept or decline' : 'Open the service',
          url: `${appUrl}#/services/${String(plan.id)}`,
          note: 'If you can no longer make it, please decline in the app so your leader knows.',
        })
        outbox.push({ kind: 'remind', batch: `remind:${String(plan.id)}`, to: email, first, subject: `Reminder: ${title}, ${dayName(plan.date, true)}`, ...mail })
      }
    }
    if (dry) return preview(outbox)
    counts.reminders = outbox.length - mark
  }

  // ---- 4. The week ahead: one email a week. ----
  const weeklyClaim = !dry && due('weekly')
  if (dry === 'weekly' || weeklyClaim || hasRetry('weekly')) {
    const mark = outbox.length
    for (const { p, email, first } of reachable()) {
      const rows = agenda(p, now, now + 7 * 86400000)
      if (!rows.length) continue
      const mail = compose({
        church,
        logo,
        heading: 'Your week at church',
        intro: `Hello ${first}, here is everything for the coming week in one email: the services you are on, the time to arrive, and the rehearsals.`,
        details: rows,
        button: 'Open my schedule',
        url: `${appUrl}#/services/mine`,
        note: 'A reminder also follows two days before each service. If you can no longer make one of these, please decline it in the app so your leader knows.',
      })
      if (!dry && !weeklyClaim && !retryBatch('weekly',email)) continue
      outbox.push({ kind:'weekly', batch:weeklyClaim ? String(job('weekly')?.due) : String(retryBatch('weekly',email)), to: email, first, subject: `Your week at ${church}: ${rows.length} ${rows.length === 1 ? 'date' : 'dates'}`, ...mail })
    }
    if (dry) return preview(outbox)
    counts.weekly = outbox.length - mark
  }
  if (dry) return json({ error: 'Unknown preview.' }, 400)

  if (outbox.length && !mailer) return json({ status: 'no-mailer', ...counts })
  // No SMTP until all due batches have been recorded. Rebuild queued mail from current
  // data so removed assignments and newly blocked dates cannot be sent after recovery.
  const open = (kind: string) => kind === 'requests' || kind === 'remind'
  for (const kind of ['blockout','nudge','requests','remind','weekly']) {
    const j=job(kind)
    if (!j || j.paused) continue
    const recipients=outbox.filter(o=>o.kind===kind).map(o=>({batch:o.batch,address:o.to}))
    if(kind==='nudge' && (job('blockout')?.paused || !job('blockout')?.done))continue
    if(due(kind) || (open(kind) && recipients.length)){
      const q=await admin.rpc('queue_mail',{kind,expected_due:j.due,recipients})
      if(q.error || !q.data) return json({error:'Batch changed. Retry safely.'},503)
    }
    const check=await admin.rpc('reconcile_mail',{kind,live:recipients,snapshot_time:snapshot})
    if(check.error) return json({error:'Queue unavailable'},503)
  }
  for (const o of outbox) {
    const {data:ticket,error:reservation} = await admin.rpc('reserve_mail',{kind:o.kind,cycle:o.batch,address:o.to})
    if (reservation) return json({error:'Unable to reserve delivery'},503)
    if (!ticket) continue
    const record = async (state:string) => {
      const {error} = await admin.from('mail_attempts').update({state}).eq('id',ticket)
      if (error) console.error('Mail history unavailable',ticket)
    }
    try {
      await mailer!.sendMail({ from, to: o.to, subject: o.subject, html: o.html, text: o.text })
    } catch (e) {
      // A lost connection after SMTP acceptance is ambiguous. Never resend automatically.
      await record(Number((e as {responseCode?:number}).responseCode) >= 400 ? 'failed' : 'unknown')
      console.error('email failed', o.to.replace(/^[^@]*/, '…'), (e as Error).message)
      counts.failed++
      continue
    }
    await record('accepted')
    if (o.marks?.length) {
      const {error} = await admin.from('reminders_sent').upsert(o.marks)
      if (error) return json({error:'Request sent but receipt not saved'},503)
    }
  }
  return json({ status: 'ok', hold: !requestsOn, ...counts })
})
