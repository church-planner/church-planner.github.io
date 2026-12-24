import { useEffect, useRef, useState } from 'react'
import { locale, t } from './i18n'
import { Icon } from './icons'
import type { Notice } from './logic/notices'
import { fmtTime } from './ui'

const day = (d: string) => new Date(d + 'T00:00').toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })

/** Top-right bell: what is waiting for you, in one small panel. */
export function Bell({ list, count }: { list: Notice[]; count: number }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc) }
  }, [open])

  // A long run of requests (every Sunday of the season) is cut to the next three.
  const requests = list.filter((n) => n.kind === 'request')
  const extra = Math.max(0, requests.length - 3)
  const shown = [...requests.slice(0, 3), ...list.filter((n) => n.kind !== 'request')]

  const row = (n: Notice) => {
    const close = () => setOpen(false)
    if (n.kind === 'request')
      return (
        <a key={n.key} className="notice-row urgent" href={`#/services/${n.planId}`} onClick={close}>
          <span className="notice-icon"><Icon name="inbox" size={18} /></span>
          <span><b>{t('Answer needed')}</b><strong>{n.title}</strong><small>{day(n.date)}{n.role ? ` · ${n.role}` : ''}</small></span>
        </a>
      )
    if (n.kind === 'soon')
      return (
        <a key={n.key} className="notice-row" href={`#/services/${n.planId}`} onClick={close}>
          <span className="notice-icon"><Icon name="calendar" size={18} /></span>
          <span>
            <b>{n.days === 0 ? t('You serve today') : n.days === 1 ? t('You serve tomorrow') : t('You serve in {n} days', { n: n.days })}</b>
            <strong>{n.title}</strong>
            <small>{[n.time && fmtTime(n.time), n.role].filter(Boolean).join(' · ')}</small>
          </span>
        </a>
      )
    if (n.kind === 'audition')
      return (
        <a key={n.key} className="notice-row urgent" href="#/auditions" onClick={close}>
          <span className="notice-icon"><Icon name="people" size={18} /></span>
          <span><b>{t('Answer needed')}</b><strong>{n.count === 1 ? t('1 audition request') : t('{n} audition requests', { n: n.count })}</strong><small>{t('Someone asked to join the choir')}</small></span>
        </a>
      )
    if (n.kind === 'mention')
      return (
        <a key={n.key} className="notice-row urgent" href="#/chat" onClick={close}>
          <span className="notice-icon"><Icon name="chat" size={18} /></span>
          <span><b>{n.count === 1 ? t('You were mentioned') : t('You were mentioned {n} times', { n: n.count })}</b><strong>{n.by}</strong><small>{n.text}</small></span>
        </a>
      )
    if (n.kind === 'chat')
      return (
        <a key={n.key} className="notice-row urgent" href="#/chat" onClick={close}>
          <span className="notice-icon"><Icon name="chat" size={18} /></span>
          <span><b>{n.count === 1 ? t('1 new message') : t('{n} new messages', { n: n.count })}</b><strong>{n.by}</strong><small>{n.text}</small></span>
        </a>
      )
    return (
      <a key={n.key} className="notice-row" href="#/" onClick={close}>
        <span className="notice-icon"><Icon name="bell" size={18} /></span>
        <span><b>{t('Announcement')}</b><strong>{n.title}</strong><small>{day(n.date)}</small></span>
      </a>
    )
  }

  return (
    <div className="bell-wrap" ref={root}>
      <button className={count ? 'bell has-unread' : 'bell'} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}
        aria-label={count === 0 ? t('Notifications: nothing new') : count === 1 ? t('Notifications: 1 new') : t('Notifications: {n} new', { n: count })}>
        <Icon name="bell" size={22} />
        {count > 0 && <b>{count > 99 ? '99+' : count}</b>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label={t('Notifications')}>
          <div className="bell-head">
            <strong>{t('Notifications')}</strong>
            {count > 0 && <span className="fact bad">{t('{n} new', { n: count })}</span>}
          </div>
          {list.length === 0 ? (
            <p className="bell-empty">{t('You are all caught up.')}</p>
          ) : (
            <div className="bell-list">
              {shown.map(row)}
              {extra > 0 && (
                <a className="notice-more" href="#/services" onClick={() => setOpen(false)}>
                  {t('{n} more requests to answer', { n: extra })} →
                </a>
              )}
            </div>
          )}
          <a className="bell-foot" href="#/settings" onClick={() => setOpen(false)}>{t('Notification settings')}</a>
        </div>
      )}
    </div>
  )
}
