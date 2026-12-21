import type { Donation } from '../types'

/** What an amount box holds: null = empty (nothing recorded), NaN = not a valid amount. */
export function parseAmount(text: string): number | null {
  const t = text.trim()
  if (t === '') return null
  return /^\d+([.,]\d{1,2})?$/.test(t) ? Number(t.replace(',', '.')) : NaN
}

/** Sum per member for one month ("2026-12"). */
export function monthByMember(donations: Donation[], month: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const d of donations) if (d.date.startsWith(month)) m.set(d.personId, (m.get(d.personId) ?? 0) + d.amount)
  return m
}

export const monthTotal = (donations: Donation[], month: string) =>
  donations.filter((d) => d.date.startsWith(month)).reduce((s, d) => s + d.amount, 0)

/**
 * Applies the sheet's changes for one month and returns the new list.
 * One entry per member per month: null removes the member's entries, a number keeps exactly one.
 * New entries get a fixed id per member and month, so saving twice can never count twice.
 */
export function applySheet(donations: Donation[], month: string, changes: { personId: string; amount: number | null }[]): Donation[] {
  let next = donations.map((d) => ({ ...d }))
  for (const { personId, amount } of changes) {
    const mine = next.filter((x) => x.personId === personId && x.date.startsWith(month))
    const drop = new Set(mine.slice(amount === null ? 0 : 1))
    next = next.filter((x) => !drop.has(x))
    if (amount === null) continue
    if (mine[0]) mine[0].amount = amount
    else next.push({ id: `cot-${month}-${personId}`, personId, fundId: '', amount, date: `${month}-01`, method: '', note: '' })
  }
  return next
}
