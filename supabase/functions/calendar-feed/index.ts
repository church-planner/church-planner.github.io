import { createClient } from 'npm:@supabase/supabase-js@2'

// A calendar feed (iCalendar) that phones and Google Calendar subscribe to.
//   GET ?t=<private token>   the member's services, rehearsals and events
// The token is the only credential (verify_jwt = false): calendar apps cannot sign in.

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
// Lines longer than 75 bytes must be folded.
const fold = (line: string) => {
  const out: string[] = []
  let rest = line
  while (new TextEncoder().encode(rest).length > 74) {
    let cut = 60
    while (new TextEncoder().encode(rest.slice(0, cut + 1)).length <= 74) cut++
    out.push(rest.slice(0, cut))
    rest = ' ' + rest.slice(cut)
  }
  out.push(rest)
  return out.join('\r\n')
}
const stamp = (date: string, time: string) => date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00'
const addMinutes = (date: string, time: string, minutes: number) => {
  const d = new Date(`${date}T${time}:00Z`)
  d.setUTCMinutes(d.getUTCMinutes() + minutes)
  return d.toISOString().slice(0, 19).replace(/[-:]/g, '')
}
const nextDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10).replace(/-/g, '')
}
const okDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const okTime = (v: unknown): v is string => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 })
  const token = new URL(req.url).searchParams.get('t') ?? ''
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response('Not found', { status: 404 })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: owner } = await admin.from('calendar_tokens').select('user_id').eq('token', token).maybeSingle()
  if (!owner) return new Response('Not found', { status: 404 })
  const { data: member } = await admin.from('members').select('email, role').eq('user_id', owner.user_id).maybeSingle()
  if (!member || !['admin', 'staff'].includes(member.role)) return new Response('Not found', { status: 404 })

  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
  const { data: rows } = await admin.from('records').select('collection, id, data').in('collection', ['plans', 'events', 'people', 'meta']).eq('deleted', false)
  const all = rows ?? []
  const settings = (all.find((r) => r.collection === 'meta' && r.id === 'settings')?.data ?? {}) as Record<string, unknown>
  const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Choir'
  const zone = typeof settings.timezone === 'string' && /^[A-Za-z_]+\/[A-Za-z_\/+-]+$/.test(settings.timezone) ? settings.timezone : ''
  const appUrl = typeof settings.appUrl === 'string' && /^https:\/\//.test(settings.appUrl) ? settings.appUrl : 'https://church-planner.github.io/'
  const email = String(member.email ?? '').trim().toLowerCase()
  const me = all.find((r) => r.collection === 'people' && String((r.data as Record<string, unknown>).email ?? '').trim().toLowerCase() === email)

  const now = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Church Planner//Choir//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(church)}`, ...(zone ? [`X-WR-TIMEZONE:${zone}`] : []), 'REFRESH-INTERVAL;VALUE=DURATION:PT2H', 'X-PUBLISHED-TTL:PT2H']
  const add = (uid: string, title: string, date: string, start: string, end: string, minutes: number, description: string, location = '') => {
    lines.push('BEGIN:VEVENT', `UID:${uid}@church-planner`, `DTSTAMP:${now}`)
    if (okTime(start)) {
      lines.push(`DTSTART:${stamp(date, start)}`, `DTEND:${okTime(end) && end > start ? stamp(date, end) : addMinutes(date, start, minutes)}`)
    } else lines.push(`DTSTART;VALUE=DATE:${date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${nextDay(date)}`)
    lines.push(`SUMMARY:${esc(title)}`)
    if (description) lines.push(`DESCRIPTION:${esc(description)}`)
    if (location) lines.push(`LOCATION:${esc(location)}`)
    lines.push('END:VEVENT')
  }

  for (const r of all) {
    const d = r.data as Record<string, unknown>
    if (!okDate(d.date) || d.date < since) continue
    const title = String(d.title ?? '').slice(0, 200) || 'Untitled'
    if (r.collection === 'plans') {
      const mine = me && Array.isArray(d.assignments)
        ? (d.assignments as Record<string, unknown>[]).find((a) => a.personId === me.id && a.status !== 'declined')
        : undefined
      const role = mine ? String(mine.position ?? '') : ''
      const notes = [
        role ? `Your role: ${role}${mine!.status === 'pending' ? ' (please accept or decline in the app)' : ''}` : '',
        okTime(d.callTime) ? `Arrive by ${d.callTime}` : '',
        okTime(d.time) ? '' : 'Time to be confirmed',
        `${appUrl}#/services/${r.id}`,
      ].filter(Boolean).join('\n')
      add(`plan-${r.id}`, role ? `${title} · ${role}` : title, d.date, String(d.time ?? ''), String(d.endTime ?? ''), 120, notes)
      // Rehearsals and other times set on the service, unless the same slot is already a calendar event.
      for (const x of (Array.isArray(d.times) ? d.times : []) as Record<string, unknown>[]) {
        if (!okDate(x.date) || x.date < since) continue
        if (all.some((e) => e.collection === 'events' && (e.data as Record<string, unknown>).date === x.date && (e.data as Record<string, unknown>).start === x.start)) continue
        add(`time-${r.id}-${String(x.id ?? '').replace(/[^A-Za-z0-9]/g, '')}`, `${String(x.label ?? 'Rehearsal').slice(0, 120)} · ${title}`, x.date, String(x.start ?? ''), String(x.end ?? ''), 120, `For ${title}\n${appUrl}#/services/${r.id}`)
      }
    } else if (r.collection === 'events') {
      add(`event-${r.id}`, title, d.date, String(d.start ?? ''), String(d.end ?? ''), 60, String(d.description ?? '').slice(0, 1000), String(d.room ?? '').slice(0, 200))
    }
  }
  lines.push('END:VCALENDAR')
  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=900', 'X-Robots-Tag': 'noindex' },
  })
})
