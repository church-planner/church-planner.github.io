// Authorization Code with PKCE for a browser-only client. No secret or persistent bearer token.
const pendingKey = 'choir-spotify-pending'
const client = 'e8c87cf44fb141b8ac4510e1bd37b1a1'
const callbackUrl = location.origin + '/'
export type Destination = { planId: string; sectionId: string }
type Request = { destination?: Destination; owner: string; playlist: string; client: string; state: string; verifier: string; expires: number }
let returned: (Request & { code: string }) | undefined
let session: { owner: string; token: string; expires: number } | undefined

// Consume Spotify's query before Supabase processes any authentication callback.
export function captureSpotifyReturn() {
  const query = new URLSearchParams(location.search)
  const state = query.get('state')
  if (!state?.startsWith('choir-')) return
  history.replaceState(null, '', location.pathname + '#/songs/playlists')
  const raw = sessionStorage.getItem(pendingKey)
  if (!raw) return
  const request: Request = JSON.parse(raw)
  if (request.client !== client || request.state !== state || Date.now() >= request.expires) return
  sessionStorage.removeItem(pendingKey)
  if (request.destination) history.replaceState(null, '', location.pathname + '#/services/' + encodeURIComponent(request.destination.planId) + '/edit')
  returned = { ...request, code: query.get('code') ?? '' }
}

const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
export function returningPicker(owner: string, planId: string) {
  if (returned?.owner === owner && returned.destination?.planId === planId) return returned.destination.sectionId
}

export async function connectSpotify(owner: string, playlist: string, destination?: Destination) {
  const verifier = encode(crypto.getRandomValues(new Uint8Array(48)))
  const state = 'choir-' + encode(crypto.getRandomValues(new Uint8Array(24)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const request: Request = { destination, owner, playlist, client, state, verifier, expires: Date.now() + 600000 }
  sessionStorage.setItem(pendingKey, JSON.stringify(request))
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    response_type: 'code', client_id: client, redirect_uri: callbackUrl,
    code_challenge_method: 'S256', code_challenge: encode(new Uint8Array(digest)),
    show_dialog: 'true', scope: 'playlist-read-private', state,
  }))
}

export function disconnectSpotify() {
  session = undefined
  returned = undefined
  sessionStorage.removeItem(pendingKey)
}
export const spotifyToken = (owner: string) =>
  session && session.owner === owner && Date.now() < session.expires ? session.token : ''

export function resumeSpotify(owner: string) {
  const request = returned
  returned = undefined
  if (!request || request.owner !== owner) return
  return { playlist: request.playlist, authorize: async (signal: AbortSignal) => {
    if (!request.code) throw Error('401')
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', signal, credentials: 'omit', redirect: 'error',
      body: new URLSearchParams({ grant_type: 'authorization_code', code: request.code,
        redirect_uri: callbackUrl, client_id: request.client, code_verifier: request.verifier }),
    })
    if (!response.ok) throw Error('401')
    const data = await response.json()
    signal.throwIfAborted()
    if (!data.access_token) throw Error('401')
    session = { owner, token: data.access_token, expires: Date.now() + (data.expires_in - 30) * 1000 }
    return session.token
  } }
}
