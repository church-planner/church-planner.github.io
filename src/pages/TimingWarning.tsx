import { t } from '../i18n'
import type { serviceTiming } from '../logic/services'

export default function TimingWarning({ timing, detailed = false }: {
  timing: ReturnType<typeof serviceTiming>
  detailed?: boolean
}) {
  const { planned, duration, difference } = timing
  if (!difference || duration === null) return null
  const n = Math.abs(difference)
  const label = difference > 0 ? t('{n} min over', { n }) : t('{n} min unplanned', { n })
  const badge = <span className={difference > 0 ? 'fact bad' : 'fact wait'}>{label}</span>
  if (!detailed) return badge
  return (
    <div className="facts-line" role="status">
      {badge}
      <progress max={duration} value={Math.min(planned,duration)} aria-label={t('Planned minutes')} style={{width:'100%',height:6,accentColor:difference > 0 ? 'var(--bad)' : 'var(--accent)'}} />
      <span className="muted small">{t('{used} of {total} min planned', { used: planned, total: duration })}</span>
    </div>
  )
}
