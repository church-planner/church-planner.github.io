import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

// Phone and browser notifications (Web Push). Every action needs a signed-in member.
//   { action: 'key' }                          the public key a device needs to subscribe
//   { action: 'subscribe', endpoint, p256dh, auth }   remembers this device for the caller
//   { action: 'unsubscribe', endpoint }        forgets it
//   { action: 'test', sample? }                sends the caller a sample notification
//   { action: 'message', messageId }           notifies the choir of the caller's own new chat message, once each; people named with @ are told so
//   { action: 'invite', planId }               admin: notifies people newly asked to serve on that plan, once each
//   { action: 'removed', change }              database only (private key): tells someone a role was taken away from them, once
// The signing keys are created on first use and kept in app_secrets, which only the server can read.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

type Admin = ReturnType<typeof createClient>
type Rec = Record<string, unknown>
const DEFAULT_APP_URL = 'https://church-planner.github.io/'
// Notifications are only ever sent to the real push services, never to an address a caller made up.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/

/** Compares two strings without revealing, through timing, how much of them matched. */
function same(a: string, b: string) {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function keys(admin: Admin) {
  const { data } = await admin.from('app_secrets').select('name, value').in('name', ['vapid_public', 'vapid_private'])
  let pub = data?.find((r) => r.name === 'vapid_public')?.value as string | undefined
  let priv = data?.find((r) => r.name === 'vapid_private')?.value as string | undefined
  if (!pub || !priv) {
    const made = webpush.generateVAPIDKeys()
    pub = made.publicKey
    priv = made.privateKey
    await admin.from('app_secrets').upsert([{ name: 'vapid_public', value: pub }, { name: 'vapid_private', value: priv }])
  }
  return { pub, priv }
}

/** Sends one notification to every device of a user. Returns how many devices accepted it. */
async function notify(admin: Admin, vapid: { pub: string; priv: string }, userId: string, payload: { title: string; body: string; url: string; tag?: string }) {
  const { data: subs } = await admin.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', userId)
  let ok = 0
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), {
        vapidDetails: { subject: DEFAULT_APP_URL, publicKey: vapid.pub, privateKey: vapid.priv },
        TTL: 86400,
        urgency: 'high',
      })
      ok++
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      // The device unsubscribed or the app was removed: forget it.
      if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
      else console.error('push failed', status, (e as Error).message)
    }
  }
  return ok
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const body = (await req.json().catch(() => ({}))) as Rec

  // The database reports a role taken away. It proves itself with the private key, like the scheduled emails.
  if (body.action === 'removed') {
    const { data: key } = await admin.from('app_secrets').select('value').eq('name', 'cron').maybeSingle()
    if (!same(req.headers.get('x-cron-secret') ?? '', String(key?.value ?? ''))) return json({ error: 'Not allowed.' }, 403)
    const change = Number(body.change)
    if (!Number.isSafeInteger(change)) return json({ error: 'Unknown change.' }, 400)
    const { data: rows } = await admin.rpc('plan_change', { change })
    const c = (Array.isArray(rows) ? rows[0] : null) as { plan_id: string; actor: string | null; person_id: string | null; role: string | null; at: string } | null
    if (!c?.person_id || Date.now() - new Date(c.at).getTime() > 10 * 60000) return json({ status: 'ok', sent: 0 })
    const [{ data: row }, { data: person }, { data: meta }, { data: done }] = await Promise.all([
      admin.from('records').select('data, deleted').eq('collection', 'plans').eq('id', c.plan_id).maybeSingle(),
      admin.from('records').select('data').eq('collection', 'people').eq('id', c.person_id).eq('deleted', false).maybeSingle(),
      admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle(),
      admin.from('reminders_sent').select('assignment_id').eq('assignment_id', `removed:${change}`),
    ])
    const plan = (row?.data ?? {}) as Rec
    const date = String(plan.date ?? '')
    // Nothing to say about a deleted or past service, or when the person was put straight back on that role.
    if (!row || row.deleted || done?.length || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < new Date(Date.now() - 86400000).toISOString().slice(0, 10)) return json({ status: 'ok', sent: 0 })
    if (((plan.assignments ?? []) as Rec[]).some((a) => a.personId === c.person_id && a.position === c.role)) return json({ status: 'ok', sent: 0 })
    const email = String((person?.data as Rec | undefined)?.email ?? '').trim().toLowerCase()
    if (!email) return json({ status: 'ok', sent: 0 })
    const { data: member } = await admin.from('members').select('user_id').ilike('email', email.replace(/[\\%_]/g, '\\$&')).in('role', ['admin', 'staff']).maybeSingle()
    // Someone who took themselves off already knows.
    if (!member?.user_id || member.user_id === c.actor) return json({ status: 'ok', sent: 0 })
    const settings = (meta?.data ?? {}) as Rec
    const appUrl = typeof settings.appUrl === 'string' && /^https:\/\//.test(settings.appUrl) ? settings.appUrl : DEFAULT_APP_URL
    const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
    await admin.from('reminders_sent').upsert({ assignment_id: `removed:${change}`, plan_id: c.plan_id, plan_start: 'removed', channel: 'push' })
    const sent = await notify(admin, await keys(admin), member.user_id as string, {
      title: 'Schedule change',
      body: `You are no longer on ${c.role || 'the team'} for ${String(plan.title ?? 'Service')}, ${day}.`,
      url: `${appUrl}#/services/mine`,
      tag: `removed-${change}`,
    })
    return json({ status: 'ok', sent })
  }

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: caller } = await admin.auth.getUser(token)
  if (!caller?.user) return json({ error: 'Please sign in again.' }, 401)
  const { data: me } = await admin.from('members').select('role').eq('user_id', caller.user.id).maybeSingle()
  if (me?.role !== 'admin' && me?.role !== 'staff') return json({ error: 'Not allowed.' }, 403)

  const vapid = await keys(admin)

  if (body.action === 'key') return json({ key: vapid.pub })

  if (body.action === 'subscribe') {
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
    const p256dh = typeof body.p256dh === 'string' ? body.p256dh : ''
    const auth = typeof body.auth === 'string' ? body.auth : ''
    let host = ''
    try {
      const u = new URL(endpoint)
      if (u.protocol === 'https:') host = u.hostname
    } catch { /* not a URL */ }
    if (!PUSH_HOSTS.test(host) || endpoint.length > 1000 || !/^[\w-]{20,200}=*$/.test(p256dh) || !/^[\w-]{10,100}=*$/.test(auth))
      return json({ error: 'This device cannot receive notifications.' }, 400)
    const { count } = await admin.from('push_subscriptions').select('endpoint', { count: 'exact', head: true }).eq('user_id', caller.user.id)
    if ((count ?? 0) >= 10) await admin.from('push_subscriptions').delete().eq('user_id', caller.user.id)
    const { error } = await admin.from('push_subscriptions').upsert({ endpoint, user_id: caller.user.id, p256dh, auth })
    if (error) return json({ error: error.message }, 500)
    return json({ status: 'subscribed' })
  }

  if (body.action === 'unsubscribe') {
    await admin.from('push_subscriptions').delete().eq('endpoint', String(body.endpoint ?? '')).eq('user_id', caller.user.id)
    return json({ status: 'unsubscribed' })
  }

  const { data: meta } = await admin.from('records').select('data').eq('collection', 'meta').eq('id', 'settings').maybeSingle()
  const settings = (meta?.data ?? {}) as Rec
  const church = typeof settings.churchName === 'string' && settings.churchName ? settings.churchName : 'Choir'
  const appUrl = typeof settings.appUrl === 'string' && /^https:\/\//.test(settings.appUrl) ? settings.appUrl : DEFAULT_APP_URL

  if (body.action === 'test') {
    // { sample: 'mention' } shows the caller what a chat mention looks like, on their own devices only.
    const sent = body.sample === 'mention'
      ? await notify(admin, vapid, caller.user.id, { title: 'Grady mentioned you', body: 'Sample: can you lead the opening song on Sunday?', url: `${appUrl}#/chat`, tag: 'mention-sample' })
      : await notify(admin, vapid, caller.user.id, { title: church, body: 'Notifications are working on this device.', url: appUrl, tag: 'test' })
    return json({ status: sent ? 'sent' : 'none', sent })
  }

  // 'message' tells the whole choir about the caller's new chat message; people named with @ get "mentioned you".
  // 'mention' (older copies of the app) only tells the people named.
  if (body.action === 'message' || body.action === 'mention') {
    const everyone = body.action === 'message'
    const messageId = typeof body.messageId === 'string' ? body.messageId.slice(0, 80) : ''
    const { data: row } = await admin.from('records').select('data, deleted').eq('collection', 'messages').eq('id', messageId).maybeSingle()
    const msg = (row?.data ?? {}) as Rec
    // Only the author can announce their own message, and only while it is fresh.
    if (!row || row.deleted || msg.uid !== caller.user.id) return json({ error: 'That message was not found.' }, 404)
    if (Date.now() - new Date(String(msg.at ?? '')).getTime() > 10 * 60000) return json({ status: 'ok', sent: 0 })
    const text = String(msg.text ?? '')
    const low = text.toLowerCase()
    if (!everyone && !low.includes('@')) return json({ status: 'ok', sent: 0 })

    const [{ data: done }, { data: people }, { data: members }, { data: groups }] = await Promise.all([
      admin.from('reminders_sent').select('assignment_id').eq('plan_id', messageId).in('plan_start', ['mention', 'chat']),
      admin.from('records').select('data').eq('collection', 'people').eq('deleted', false),
      admin.from('members').select('user_id, email').in('role', ['admin', 'staff']),
      admin.from('records').select('data').eq('collection', 'groups').eq('deleted', false),
    ])
    const already = new Set((done ?? []).map((r) => r.assignment_id))
    const userOf = new Map((members ?? []).map((m) => [String(m.email ?? '').trim().toLowerCase(), m.user_id as string]))
    // The same people who can read the chat: active members of the band or singers groups.
    const choir = new Set<string>()
    for (const g of groups ?? []) {
      const d = g.data as Rec
      if (['band', 'singer', 'singers', 'vocals', 'avl'].includes(String(d.name ?? '').trim().toLowerCase()))
        for (const id of (Array.isArray(d.memberIds) ? d.memberIds : []) as unknown[]) choir.add(String(id))
    }
    const letter = /[\p{L}\p{N}]/u
    const named = new Set<string>()
    const others = new Set<string>()
    for (const r of people ?? []) {
      const p = r.data as Rec
      if (p.status !== 'member' || !choir.has(String(p.id))) continue
      const userId = userOf.get(String(p.email ?? '').trim().toLowerCase())
      if (!userId || userId === caller.user.id) continue
      const name = `${String(p.firstName ?? '')} ${String(p.lastName ?? '')}`.trim().toLowerCase()
      // The same rule the app uses to highlight a name: "@Name" not glued to other letters.
      let hit = false
      for (let at = name ? low.indexOf('@' + name) : -1; at !== -1 && !hit; at = low.indexOf('@' + name, at + 1))
        hit = (at === 0 || !letter.test(low[at - 1])) && !letter.test(low[at + 1 + name.length] ?? '')
      if (hit) named.add(userId)
      else if (everyone) others.add(userId)
    }
    for (const id of named) others.delete(id)
    const by = String(msg.by ?? 'Someone')
    const shown = text === '[Sticker]' || /^\[GIF giphy:[A-Za-z0-9]+\]$/.test(text) ? 'Sent a sticker' : text.replace(/\s+/g, ' ').slice(0, 140)
    let sent = 0
    for (const [userId, mention] of [...[...named].map((u) => [u, true] as const), ...[...others].map((u) => [u, false] as const)].slice(0, 80)) {
      const key = `${messageId}:${userId}`
      if (already.has(key)) continue
      await admin.from('reminders_sent').upsert({ assignment_id: key, plan_id: messageId, plan_start: mention ? 'mention' : 'chat', channel: 'push' })
      if (await notify(admin, vapid, userId, { title: mention ? `${by} mentioned you` : by, body: shown, url: `${appUrl}#/chat`, tag: `chat-${messageId}` })) sent++
    }
    return json({ status: 'ok', sent })
  }

  if (body.action === 'invite') {
    if (me.role !== 'admin') return json({ error: 'Only an administrator can do this.' }, 403)
    const planId = typeof body.planId === 'string' ? body.planId : ''
    const { data: row } = await admin.from('records').select('data, deleted').eq('collection', 'plans').eq('id', planId).maybeSingle()
    if (!row || row.deleted) return json({ error: 'That service was not found.' }, 404)
    const plan = row.data as Rec
    const date = String(plan.date ?? '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < new Date(Date.now() - 86400000).toISOString().slice(0, 10)) return json({ status: 'ok', sent: 0 })
    const pending = ((plan.assignments ?? []) as Rec[]).filter((a) => a.status === 'pending')
    if (!pending.length) return json({ status: 'ok', sent: 0 })

    const [{ data: done }, { data: people }, { data: members }] = await Promise.all([
      admin.from('reminders_sent').select('assignment_id').eq('plan_id', planId).eq('plan_start', 'push'),
      admin.from('records').select('data').eq('collection', 'people').eq('deleted', false),
      admin.from('members').select('user_id, email').in('role', ['admin', 'staff']),
    ])
    const already = new Set((done ?? []).map((r) => r.assignment_id))
    const emailOf = new Map((people ?? []).map((r) => [String((r.data as Rec).id), String((r.data as Rec).email ?? '').trim().toLowerCase()]))
    const userOf = new Map((members ?? []).map((m) => [String(m.email ?? '').trim().toLowerCase(), m.user_id as string]))
    const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })

    let sent = 0
    for (const a of pending) {
      if (already.has(String(a.id))) continue
      const email = emailOf.get(String(a.personId))
      const userId = email ? userOf.get(email) : undefined
      if (!userId) continue
      const delivered = await notify(admin, vapid, userId, {
        title: "You've been asked to serve",
        body: `${String(plan.title ?? 'Service')}, ${day}${a.position ? ` · ${a.position}` : ''}. Tap to accept or decline.`,
        url: `${appUrl}#/services/${planId}`,
        tag: `invite-${a.id}`,
      })
      if (!delivered) continue
      sent++
      await admin.from('reminders_sent').upsert({ assignment_id: String(a.id), plan_id: planId, plan_start: 'push', channel: 'push' })
    }
    return json({ status: 'ok', sent })
  }

  return json({ error: 'Unknown action.' }, 400)
})
