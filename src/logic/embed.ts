export type Embed = { src: string; kind: 'youtube' | 'spotify'; href: string }

/** The in-app player address for a song link, or null when the link cannot be played inside the app. */
export function embedFor(link: string | undefined): Embed | null {
  let url: URL
  try {
    url = new URL((link ?? '').trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
  if (host === 'youtube.com' || host === 'youtu.be') {
    const id = host === 'youtu.be' ? url.pathname.slice(1) : url.pathname === '/watch' ? url.searchParams.get('v') ?? '' : (url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] ?? '')
    if (!/^[\w-]{11}$/.test(id)) return null
    return { kind: 'youtube', href: `https://www.youtube.com/watch?v=${id}`, src: `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0` }
  }
  if (host === 'open.spotify.com') {
    const m = url.pathname.match(/^\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]{22})$/)
    if (!m) return null
    return { kind: 'spotify', href: url.href, src: `https://open.spotify.com/embed/${m[1]}/${m[2]}` }
  }
  return null
}

/** A small picture for a YouTube link, or undefined for anything else. */
export function youtubeThumb(link: string | undefined): string | undefined {
  const e = embedFor(link)
  const id = e?.kind === 'youtube' ? e.href.slice(-11) : ''
  return /^[\w-]{11}$/.test(id) ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : undefined
}
