// Church social pages shown in the footer. Only real https links to the named platform are ever rendered.
export const SOCIALS = {
  facebook: ['Facebook', ['facebook.com', 'fb.com', 'fb.me']],
  instagram: ['Instagram', ['instagram.com']],
  youtube: ['YouTube', ['youtube.com', 'youtu.be']],
  tiktok: ['TikTok', ['tiktok.com']],
} as const
export type Social = keyof typeof SOCIALS
export type Socials = Partial<Record<Social, string>>

export function socialUrl(kind: Social, value: string | undefined): string {
  const text = (value ?? '').trim()
  if (!text) return ''
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text)
    const host = url.hostname.toLowerCase().replace(/^(www|m|web)\./, '')
    if (url.username || url.password || !(SOCIALS[kind][1] as readonly string[]).includes(host)) return ''
    if (url.pathname.length < 2) return ''
    url.protocol = 'https:'
    return url.href
  } catch {
    return ''
  }
}
