import { useState } from 'react'
import { t } from '../i18n'
import { save, uid, useDB } from '../store'
import { Empty, Field, Header, Modal, formData, fullName } from '../ui'

export default function Groups() {
  const db = useDB()
  const [adding, setAdding] = useState(false)

  return (
    <>
      <Header title={t('Groups')}>
        <button className="primary admin-only" onClick={() => setAdding(true)}>
          {t('New group')}
        </button>
      </Header>

      {db.groups.length === 0 ? (
        <div className="card">
          <Empty>{t('No groups yet.')}</Empty>
        </div>
      ) : (
        <div className="grid">
          {db.groups.map((g) => (
            <a key={g.id} className="card" href={`#/groups/${g.id}`}>
              <h2 style={{ marginBottom: '.25rem' }}>{g.name}</h2>
              <div className="muted small">
                {[g.meetingDay, g.location].filter(Boolean).join(' · ') || t('No meeting time set')}
              </div>
              <div className="small" style={{ marginTop: '.5rem' }}>
                {g.memberIds.length === 1 ? t('1 member') : t('{n} members', { n: g.memberIds.length })}
                {g.leaderId && ` · ${t('Led by {name}', { name: fullName(db.people.find((p) => p.id === g.leaderId)) })}`}
              </div>
            </a>
          ))}
        </div>
      )}

      {adding && (
        <Modal title={t('New group')} onClose={() => setAdding(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = formData(e)
              const id = uid()
              save('groups', {
                id,
                name: f.name,
                description: f.description,
                meetingDay: f.meetingDay,
                location: f.location,
                leaderId: '',
                memberIds: [],
                sessions: [],
              })
              location.hash = `#/groups/${id}`
            }}
          >
            <div className="full">
              <Field label={t('Group name')}>
                <input name="name" required autoFocus />
              </Field>
            </div>
            <Field label={t('Meets (day and time)')}>
              <input name="meetingDay" placeholder={t('Wednesday 7:00 PM')} />
            </Field>
            <Field label={t('Location')}>
              <input name="location" />
            </Field>
            <div className="full">
              <Field label={t('Description')}>
                <textarea name="description" rows={3} />
              </Field>
            </div>
            <div className="form-actions">
              <span />
              <button className="primary">{t('Create group')}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
