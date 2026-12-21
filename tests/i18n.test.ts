import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fr } from '../src/fr'
import { loadLanguage, t, useLangForTest } from '../src/i18n'

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []
  })

/** Every text passed to t('...') anywhere in the app. */
const used = new Set<string>()
for (const file of files('src')) {
  const code = readFileSync(file, 'utf8')
  for (const m of code.matchAll(/\bt\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`([^`$]*)`)/g))
    used.add((m[1] ?? m[2] ?? m[3]).replace(/\\(['"\\])/g, '$1'))
}

describe('French', () => {
  it('has a translation for every text the app shows', () => {
    expect([...used].filter((k) => !(k in fr))).toEqual([])
  })
  it('keeps the same {placeholders} as the English text', () => {
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
    expect(Object.entries(fr).filter(([en, french]) => holes(en) !== holes(french)).map(([en]) => en)).toEqual([])
  })
  it('fills placeholders and falls back to English for unknown text', async () => {
    useLangForTest('en')
    expect(t('Show all {n}', { n: 5 })).toBe('Show all 5')
    useLangForTest('fr')
    await loadLanguage()
    expect(t('Sign in')).toBe(fr['Sign in'])
    expect(t('Show all {n}', { n: 5 })).toBe(fr['Show all {n}'].replace('{n}', '5'))
    expect(t('A text nobody translated')).toBe('A text nobody translated')
  })
})
