import { useCallback, useEffect, useState } from 'react'
import { supabase } from './cloud'

/**
 * Collective cotisation totals, one per month ("2026-12" -> 480).
 * This is all a member's device ever receives: individual entries stay on the server for administrators.
 */
export interface Totals {
  state: 'loading' | 'ready' | 'error'
  months: Map<string, number>
  /** When the totals were last confirmed by the server. */
  updatedAt: Date | null
  /** True when the latest refresh failed, so the numbers shown may be out of date. */
  stale: boolean
  refresh: () => void
}

export function useCotisationTotals(): Totals {
  const [totals, setTotals] = useState<Omit<Totals, 'refresh'>>({ state: 'loading', months: new Map(), updatedAt: null, stale: false })
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('cotisation_totals')
    if (error) setTotals((t) => (t.state === 'ready' ? { ...t, stale: true } : { ...t, state: 'error' }))
    else
      setTotals({
        state: 'ready',
        months: new Map((data as { month: string; total: number }[]).map((r) => [r.month, Number(r.total)])),
        updatedAt: new Date(),
        stale: false,
      })
  }, [])
  useEffect(() => {
    const onWake = () => document.visibilityState === 'visible' && void load()
    void load()
    const timer = setInterval(onWake, 60_000)
    document.addEventListener('visibilitychange', onWake)
    addEventListener('online', onWake)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onWake)
      removeEventListener('online', onWake)
    }
  }, [load])
  return { ...totals, refresh: () => void load() }
}
