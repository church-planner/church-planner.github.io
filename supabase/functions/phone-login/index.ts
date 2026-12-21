// Phone-number sign-in was retired: everyone signs in with their email address.
// The function is kept only so old copies of the app get a clear answer.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve((req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  return new Response(JSON.stringify({ error: 'Please sign in with your email address.' }), {
    status: 410,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
})
