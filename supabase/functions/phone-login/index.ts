import { createClient } from 'npm:@supabase/supabase-js@2'

// Signs someone in with the phone number saved on their account plus their password.
// The phone number is only an alias: this looks up the matching email on the server
// (so emails are never revealed to the browser) and performs a normal password sign-in.
// Two-step verification, if enabled, still applies afterwards in the app.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const WRONG = 'Wrong phone number or password.'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  let body: { phone?: unknown; password?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }
  const digits = typeof body.phone === 'string' ? body.phone.replace(/\D/g, '') : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (digits.length < 7 || digits.length > 15 || !password || password.length > 200) return json({ error: WRONG }, 400)

  const url = Deno.env.get('SUPABASE_URL')!
  const options = { auth: { persistSession: false, autoRefreshToken: false } }
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options)

  const { data: member } = await admin.from('members').select('email').eq('phone', digits).maybeSingle()
  if (!member) return json({ error: WRONG }, 400)

  const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, options)
  const { data, error } = await anon.auth.signInWithPassword({ email: member.email, password })
  if (error || !data.session) return json({ error: WRONG }, 400)

  return json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token })
})
