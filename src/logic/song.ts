/**
 * Where a song's "listen" link leads. Only real web addresses are accepted, so a stored value can
 * never run script. `app` is the matching app's own address when there is one.
 */
export function songTarget(url?: string): { label: string; href: string; app: string } | null {
  let u: URL
  try {
    u = new URL((url ?? '').trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.replace(/^(www|m|music)\./, '')
  let label = 'Listen'
  let app = ''
  if (host === 'open.spotify.com' || host === 'spotify.link') {
    label = 'Spotify'
    const m = u.pathname.match(/\/(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/)
    if (m) app = `spotify:${m[1]}:${m[2]}`
  } else if (host === 'youtube.com' || host === 'youtu.be') {
    label = 'YouTube'
    app = `youtube://${u.host}${u.pathname}${u.search}`
  } else if (host === 'apple.com' || host === 'itunes.apple.com') {
    label = 'Apple Music'
    if (u.hostname === 'music.apple.com') app = `music://${u.host}${u.pathname}${u.search}`
  }
  return { label, href: u.href, app }
}
