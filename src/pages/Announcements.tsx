import { useEffect, useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { remove, save, uid, useDB } from '../store'
import type { Announcement } from '../types'
import { Field, Modal, fmtDate, formData, today } from '../ui'

/** Notices from the choir leadership. Everyone reads them on Home; administrators write them. */
export function Announcements() {
  const db = useDB()
  const admin = useIsAdmin()
  const [editing, setEditing] = useState<Announcement | null>(null)
  const [all, setAll] = useState(false)
  const [isNew, setIsNew] = useState(false)
  const exists = editing ? db.announcements.some((a) => a.id === editing.id) : false
  // Someone else deleted the announcement being edited: close the window rather than offer to post it again.
  useEffect(() => {
    if (editing && !isNew && !exists) setEditing(null)
  }, [editing, isNew, exists])
  const open = (a: Announcement, fresh: boolean) => {
    setIsNew(fresh)
    setEditing(a)
  }

  // Pinned first, then newest.
  const list = [...db.announcements].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  if (!list.length && !admin) return null
  const shown = all ? list : list.slice(0, 3)

  return (
    <div className="card announcements" style={{ marginBottom: '1.1rem' }}>
      <div className="spread">
        <div className="label">{t('Announcements')}</div>
        <button className="sm admin-only" onClick={() => open({ id: uid(), title: '', body: '', date: today(), pinned: false }, true)}>
          {t('New announcement')}
        </button>
      </div>
      {list.length === 0 ? (
        <p className="muted">{t('Nothing posted yet.')}</p>
      ) : (
        <ul className="items">
          {shown.map((a) => (
            <li key={a.id} className={admin ? 'click' : ''} onClick={admin ? () => open(a, false) : undefined}>
              <div className="grow">
                <strong>{a.title}</strong>
                {a.pinned && <span className="badge pending" style={{ marginLeft: '.5rem' }}>{t('Pinned')}</span>}
                {a.body && <div className="announcement-body">{a.body}</div>}
                <div className="muted small">{fmtDate(a.date, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length > 3 && (
        <button className="ghost sm" onClick={() => setAll(!all)}>
          {all ? t('Show fewer') : t('Show all {n}', { n: list.length })}
        </button>
      )}

      {editing && (
        <Modal title={isNew ? t('New announcement') : t('Edit announcement')} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              save('announcements', { ...editing, title: f.title.trim(), body: f.body.trim(), pinned: f.pinned === 'on' })
              setEditing(null)
            }}
          >
            <div className="full">
              <Field label={t('Title')}>
                <input name="title" defaultValue={editing.title} required autoFocus maxLength={120} />
              </Field>
            </div>
            <div className="full">
              <Field label={t('Message')}>
                <textarea name="body" rows={4} defaultValue={editing.body} maxLength={2000} />
              </Field>
            </div>
            <div className="full">
              <label className="row">
                <input type="checkbox" name="pinned" defaultChecked={editing.pinned} /> {t('Keep at the top')}
              </label>
            </div>
            <div className="form-actions">
              {isNew ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (confirm(t('Delete this announcement?'))) {
                      remove('announcements', editing.id)
                      setEditing(null)
                    }
                  }}
                >
                  {t('Delete')}
                </button>
              )}
              <button className="primary">{t('Post')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
