import { createPortal } from 'react-dom'
import { t } from './i18n'
import { downloadIcs, fmtDate, fmtTime, googleCalendarUrl } from './ui'

/** Apple's Calendar can only take an event from a website as a small file, which it opens itself. */
const appleDevice = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)

export interface CalendarEntry {
  uid: string
  title: string
  date: string
  time: string
  end?: string
  description: string
}

/** Asks which calendar to put one time in. Google opens its own "new event" screen. */
export default function CalendarAsk({ entry, onClose }: { entry: CalendarEntry; onClose: () => void }) {
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal cal-ask" role="dialog" aria-label={t('Add to my calendar?')}>
        <h2>{t('Add to my calendar?')}</h2>
        <p className="muted">
          {entry.title}
          <br />
          {fmtDate(entry.date)}
          {entry.time && ` · ${fmtTime(entry.time)}`}
          {entry.time && entry.end && ` – ${fmtTime(entry.end)}`}
        </p>
        <div className="cal-ask-actions">
          <a className="btn primary" href={googleCalendarUrl(entry)} target="_blank" rel="noopener noreferrer" onClick={onClose}>
            {t('Google Calendar')}
          </a>
          {appleDevice && (
            <button
              onClick={() => {
                downloadIcs(entry)
                onClose()
              }}
            >
              {t('Apple Calendar')}
            </button>
          )}
          <button className="ghost" onClick={onClose}>
            {t('Not now')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
