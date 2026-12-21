import { useEffect, useState } from 'react'
import { supabase } from './cloud'

/**
 * Collective cotisation totals, one per month ("2026-12" -> 480).
 * This is all a member's device ever receives: individual entries stay on the server for administrators.
 */
export type Totals = { state: 'loading' | 'ready' | 'error'; months: Map<string, number> }

export function useCotisationTotals(): Totals {
  const [totals, setTotals] = useState<Totals>({ state: 'loading', months: new Map() })
  useEffect(() => {
    let alive = true
    const load = async () => {
      const { data, error } = await supabase.rpc('cotisation_totals')
      if (!alive) return
      if (error) setTotals((t) => (t.state === 'ready' ? t : { state: 'error', months: new Map() }))
      else setTotals({ state: 'ready', months: new Map((data as { month: string; total: number }[]).map((r) => [r.month, Number(r.total)])) })
    }
    const onWake = () => document.visibilityState === 'visible' && void load()
    void load()
    document.addEventListener('visibilitychange', onWake)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [])
  return totals
}
