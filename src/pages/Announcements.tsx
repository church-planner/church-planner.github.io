import { useEffect, useState } from 'react'
import { useIsAdmin } from '../auth'
import { t } from '../i18n'
import { supabase } from '../cloud'
import { flushNow, remove, save, uid, useDB } from '../store'
import type { Announcement } from '../types'
import { Field, Modal, fmtDate, formData, toast, today } from '../ui'

/** Saves first, then asks the server to email the saved announcement to every member. */
async function emailEveryone(id: string) {
  if ((await flushNow()) !== 'saved') return toast(t('Posted here, but not emailed: the announcement has not reached the server yet.'))
  const { data, error } = await supabase.functions.invoke('send-announcement', { body: { id } })
  const status = error ? 'error' : (data as { status?: string }).status
  if (status === 'sent') toast(t('Announcement emailed to {n} people.', { n: (data as { count: number }).count }))
  else if (status === 'recent') toast(t('This announcement was emailed a moment ago.'))
  else if (status === 'not-configured') toast(t('Posted here, but not emailed: email sending is not set up yet.'))
  else toast(t('Posted here, but the mail server refused the email. Check the email settings.'))
}

/** Notices from the choir leadership. Everyone reads them on Home; administrators write them. */
export function Announcements() {
  const db = useDB()
  const admin = useIsAdmin()
  const [editing, setEditing] = useState<Announcement | null>(null)
  const [all, setAll] = useState(false)
  const [openIds, setOpenIds] = useState<string[]>([])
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

  const daysAgo = (d: string) => Math.round((Date.parse(today()) - Date.parse(d)) / 86400000)

  return (
    <div className={list.length ? 'card announcements' : 'compose-only'} style={{ marginBottom: '1.1rem' }}>
      <div className="spread announce-head">
        <span className="eyebrow">{t('Announcements')}{list.length > 1 ? ` · ${list.length}` : ''}</span>
        <button className="sm admin-only" onClick={() => open({ id: uid(), title: '', body: '', date: today(), pinned: false }, true)}>
          + {t('New announcement')}
        </button>
      </div>
      {list.length > 0 && (
        <ul className="announce-list">
          {shown.map((a) => {
            const long = a.body.length > 220 || a.body.split('\n').length > 4
            const isOpen = openIds.includes(a.id)
            const age = daysAgo(a.date)
            return (
              <li key={a.id} className={a.pinned ? 'pinned' : undefined}>
                <span className="next-date sm" aria-hidden="true"><small>{fmtDate(a.date, { month: 'short' })}</small><b>{fmtDate(a.date, { day: 'numeric' })}</b></span>
                <div className="grow">
                  <div className="announce-title">
                    <strong>{a.title}</strong>
                    {a.pinned && <span className="fact you">{t('Pinned')}</span>}
                    {age <= 2 && <span className="fact ok">{age <= 0 ? t('Today') : age === 1 ? t('Yesterday') : t('New')}</span>}
                  </div>
                  {a.body && <div className={long && !isOpen ? 'announcement-body folded' : 'announcement-body'}>{a.body}</div>}
                  <div className="announce-foot">
                    {long && (
                      <button className="link" onClick={() => setOpenIds(isOpen ? openIds.filter((x) => x !== a.id) : [...openIds, a.id])}>
                        {isOpen ? t('Show less') : t('Show more')}
                      </button>
                    )}
                    <button className="link admin-only" onClick={() => open(a, false)}>{t('Edit')}</button>
                  </div>
                </div>
              </li>
            )
          })}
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
              if (f.email === 'on') void emailEveryone(editing.id)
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
                <textarea name="body" rows={5} defaultValue={editing.body} maxLength={2000} placeholder={t('What, when, where. Keep it short.')} />
              </Field>
            </div>
            <div className="full announce-options">
              <label>
                <input type="checkbox" name="email" defaultChecked={isNew} />
                <span><strong>{isNew ? t('Email this to everyone') : t('Email this to everyone again')}</strong><small>{t('It always shows on Home. Chat is not notified.')}</small></span>
              </label>
              <label>
                <input type="checkbox" name="pinned" defaultChecked={editing.pinned} />
                <span><strong>{t('Keep at the top')}</strong><small>{t('Stays above newer announcements until you unpin it.')}</small></span>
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
              <button
                type="button"
                onClick={async (e) => {
                  const f = new FormData(e.currentTarget.form!)
                  const title = String(f.get('title') ?? '').trim()
                  if (!title) return toast(t('Add a title first.'))
                  const { data, error } = await supabase.functions.invoke('send-announcement', { body: { test: true, title, body: String(f.get('body') ?? '').trim() } })
                  toast(!error && (data as { status?: string }).status === 'sent' ? t('Test sent to your email only.') : t('The test email could not be sent. Check the email settings.'))
                }}
              >
                {t('Send a test to me')}
              </button>
              <button className="primary">{t('Post')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
