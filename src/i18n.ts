import { fr } from './fr'

/**
 * English and French. English text is the key: `t('Sign in')` returns "Se connecter" in French.
 * Values in braces are filled in: `t('{n} changes', { n: 3 })`.
 * The choice is per device and applies after a reload, so no screen needs to listen for it.
 */
export type Lang = 'en' | 'fr'
const KEY = 'church-planner-lang'

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'fr') return saved
  } catch {
    // storage unavailable: fall through to the device language
  }
  return typeof navigator !== 'undefined' && /^fr\b/i.test(navigator.language) ? 'fr' : 'en'
}

export let lang: Lang = initial()
/** Locale for dates, times and money. */
export const locale = () => (lang === 'fr' ? 'fr-FR' : 'en-US')

export function setLang(next: Lang) {
  localStorage.setItem(KEY, next)
  location.reload()
}

/** For tests. */
export function useLangForTest(next: Lang) {
  lang = next
}

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = lang === 'fr' ? (fr[text] ?? text) : text
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v))
  return out
}
