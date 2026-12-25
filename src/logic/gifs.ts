// Stickers and GIFs searched live on GIPHY. Nothing is copied: a message carries only the item's id,
// and the picture is always shown straight from GIPHY's servers.

// A browser key, public by design (GIPHY requires searches to come from the person's own browser).
// The free beta key allows 100 searches an hour for the whole choir together.
const KEY = 'w18AD1oGkgNoYYBxcFiXM4yRsUFQdgSj'

export type Gif = { gif: string; title: string; thumb: string }
export type GifKind = 'stickers' | 'gifs'

const ID = /^[A-Za-z0-9]{5,40}$/

/** The chat text that stands for a GIPHY item. Older copies of the app show this text as it is. */
export const gifBody = (id: string) => `[GIF giphy:${id}]`

/**
 * The GIPHY id a chat message stands for, if it is one: the app's own short text, or a message that is
 * nothing but a pasted GIPHY link. Only the id is kept; the picture address is always rebuilt from it.
 */
export function gifFor(message: string) {
  const text = message.trim()
  return (
    /^\[GIF giphy:([A-Za-z0-9]{5,40})\]$/.exec(text) ??
    /^https:\/\/(?:media\d?|i)\.giphy\.com\/(?:media\/)?(?:v1\.[\w-]+\/)?([A-Za-z0-9]{5,40})(?:\/[\w.-]+|\.(?:gif|webp|mp4))(?:\?\S*)?$/.exec(text) ??
    /^https:\/\/(?:www\.)?giphy\.com\/(?:gifs|stickers|clips)\/(?:[\w-]+\/)?(?:[\w-]*-)?([A-Za-z0-9]{5,40})(?:\?\S*)?$/.exec(text)
  )?.[1]
}

/** Where GIPHY serves an item, 200 pixels tall. */
export const gifUrl = (id: string) => `https://media.giphy.com/media/${id}/200.webp`

type Found = { id?: unknown; title?: unknown; images?: { fixed_height_small?: { webp?: unknown; url?: unknown } } }

/** Reads one page of GIPHY's answer, keeping only well-formed items served from GIPHY itself. */
export function readGifs(answer: unknown): Gif[] {
  const data = (answer as { data?: unknown })?.data
  if (!Array.isArray(data)) return []
  return (data as Found[]).flatMap((g) => {
    const small = g.images?.fixed_height_small
    const thumb = typeof small?.webp === 'string' ? small.webp : typeof small?.url === 'string' ? small.url : ''
    if (typeof g.id !== 'string' || !ID.test(g.id) || !/^https:\/\/(media\d?|i)\.giphy\.com\//.test(thumb)) return []
    return [{ gif: g.id, title: typeof g.title === 'string' ? g.title.slice(0, 80) : '', thumb }]
  })
}

// Kept for this visit only, so opening the picker again does not spend another search.
const seen = new Map<string, Gif[]>()

/** Searches GIPHY, or lists what is trending when the search is empty. Family-safe results only. */
export async function findGifs(kind: GifKind, query: string, lang: string): Promise<Gif[]> {
  const q = query.trim().slice(0, 50)
  const name = `${kind}/${lang}/${q.toLowerCase()}`
  const had = seen.get(name)
  if (had) return had
  const url = new URL(`https://api.giphy.com/v1/${kind}/${q ? 'search' : 'trending'}`)
  url.search = new URLSearchParams({ api_key: KEY, limit: '24', rating: 'g', ...(q ? { q, lang } : {}) }).toString()
  const res = await fetch(url, { referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error(res.status === 429 ? 'busy' : 'failed')
  const list = readGifs(await res.json())
  seen.set(name, list)
  return list
}
