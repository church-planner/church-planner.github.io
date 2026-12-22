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

/** Store only the playlist ID, never tracking parameters or collaboration tokens. */
export function spotifyPlaylistId(value: string): string | null {
  const input = value.trim()
  const uri = /^spotify:playlist:([a-zA-Z0-9]{22})$/.exec(input)
  if (uri) return uri[1]
  try {
    const url = new URL(input)
    if (url.origin !== 'https://open.spotify.com' || url.username || url.password) return null
    return /^\/(?:intl-[a-z]{2}\/)?(?:embed\/)?playlist\/([a-zA-Z0-9]{22})\/?$/.exec(url.pathname)?.[1] ?? null
  } catch {
    return null
  }
}

/** The list id from a YouTube playlist link, or null. Only the id is kept, never tracking parameters. */
export function youtubePlaylistId(value: string): string | null {
  try {
    const url = new URL(value.trim())
    const host = url.hostname.replace(/^(www|m|music)\./, '')
    if (url.protocol !== 'https:' || (host !== 'youtube.com' && host !== 'youtu.be') || url.username || url.password) return null
    const id = url.searchParams.get('list') ?? ''
    return /^(PL|OLAK5uy_|UU|FL)[A-Za-z0-9_-]{10,60}$/.test(id) ? id : null
  } catch {
    return null
  }
}

export function spotifyCover(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  try {
    const url = new URL(value)
    const hosts = ['i.scdn.co', 'mosaic.scdn.co', 'image-cdn-ak.spotifycdn.com', 'image-cdn-fa.spotifycdn.com', 'i.ytimg.com']
    if (url.protocol === 'https:' && hosts.includes(url.hostname) && !url.username && !url.password && !url.port)
      return url.href
  } catch {
    return
  }
}

/** A web search for a song's words. Nothing is stored: it only opens the search in a new tab. */
export function lyricsSearch(song: { title: string; artist?: string; author?: string }): string {
  const q = [song.title, song.artist || song.author, 'lyrics'].map((x) => (x ?? '').trim()).filter(Boolean).join(' ')
  return 'https://www.google.com/search?q=' + encodeURIComponent(q)
}
