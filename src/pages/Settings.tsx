import { SOCIALS, socialUrl, type Social } from '../logic/socials'
import { NotificationSettings } from './Notifications'
import { useRef, useState } from 'react'
import { sampleDB } from '../seed'
import { useIsAdmin } from '../auth'
import { emptyDB, setDB, update, useDB } from '../store'
import type { DB } from '../types'
import { t } from '../i18n'
import { supabase } from '../cloud'
import { Field, Header, LangSwitch, Modal, downloadFile, formData, toast, today } from '../ui'
import ServiceFlowDownload from './ServiceFlowDownload'
import Account from './Account'
import Install from './Install'
import Reminders from './Reminders'
import Team from './Team'

const ARRAYS = ['people', 'songs', 'playlists', 'teams', 'plans', 'groups', 'events', 'checkins', 'funds', 'donations', 'announcements'] as const

export default function Settings() {
  const db = useDB()
  const admin = useIsAdmin()
  const fileInput = useRef<HTMLInputElement>(null)
  const hasData = ARRAYS.some((k) => k !== 'funds' && db[k].length > 0)

  const restore = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as Partial<DB>
      // Backups from before playlists were introduced have no playlist field.
      if (data.playlists === undefined) data.playlists = []
      if (!ARRAYS.every((k) => Array.isArray(data[k]))) throw new Error('missing collections')
      if (!confirm(t('Replace the shared church data, for everyone, with the contents of that backup?'))) return
      setDB({ ...emptyDB(), ...data })
    } catch {
      toast(t('That file is not a Church Planner backup.'))
    }
  }

  const [tab, setTabState] = useState(() => sessionStorage.getItem('cp-settings-tab') || 'you')
  const [erasing, setErasing] = useState(false)
  const [eraseError, setEraseError] = useState('')
  const [eraseBusy, setEraseBusy] = useState(false)
  const setTab = (id: string) => {
    sessionStorage.setItem('cp-settings-tab', id)
    setTabState(id)
  }
  const TABS: [string, string, string][] = [
    ['you', 'You', 'Your sign-in, notifications and this device.'],
    ['church', 'Church', 'Name, social links and the emails people receive.'],
    ['team', 'Team', 'Who can sign in and who can edit.'],
    ['data', 'Data', 'Backups and erasing.'],
  ]
  const current = TABS.find((x) => x[0] === tab) ?? TABS[0]

  const language = (
    <div className="card setting-line">
      <h2>{t('Language')}</h2>
      <LangSwitch />
    </div>
  )

  if (!admin)
    return (
      <>
        <Header title={t('Account')} />
        <div className="stack settings-body">
          <Account />
          <NotificationSettings />
          {language}
          <Install />
        </div>
      </>
    )

  return (
    <>
      <Header title={t('Settings')} sub={t(current[2])} />
      <div className="seg settings-tabs" role="tablist">
        {TABS.map(([id, name]) => (
          <button key={id} role="tab" aria-selected={current[0] === id} className={current[0] === id ? 'on' : ''} onClick={() => setTab(id)}>
            {t(name)}
          </button>
        ))}
      </div>
      <div className="stack settings-body">
        {current[0] === 'you' && <>
          <Account />
          <NotificationSettings />
          {language}
          <Install />
          <ServiceFlowDownload />
        </>}

        {current[0] === 'church' && <>
        <div className="card">
          <h2>{t('Church')}</h2>
          <div className="form">
            <Field label={t('Church name')}>
              <input value={db.churchName} onChange={(e) => update((d) => (d.churchName = e.target.value))} />
            </Field>
            <Field label={t('Currency')}>
              <input
                value={db.currency}
                maxLength={3}
                placeholder="USD"
                onChange={(e) => update((d) => (d.currency = e.target.value.toUpperCase()))}
              />
            </Field>
          </div>
        </div>

        <details className="card teams-fold social-fold">
          <summary>
            <strong>{t('Social media')}</strong>
            <span className="muted small">{t('{n} of {m} added', { n: (Object.keys(SOCIALS) as Social[]).filter((k) => socialUrl(k, db.socials?.[k] ?? '')).length, m: Object.keys(SOCIALS).length })}</span>
          </summary>
          <p className="muted small">{t('Paste the full link to each page. Empty ones are hidden.')}</p>
          <div className="form" style={{ marginTop: '.8rem' }}>
            {(Object.keys(SOCIALS) as Social[]).map((kind) => {
              const value = db.socials?.[kind] ?? ''
              return (
                <Field key={kind} label={SOCIALS[kind][0]}>
                  <input inputMode="url" maxLength={300} value={value} placeholder={`https://${SOCIALS[kind][1][0]}/…`}
                    onChange={(e) => update((d) => { d.socials = { ...d.socials, [kind]: e.target.value } })} />
                  {value.trim() && !socialUrl(kind, value) && <small className="notice bad">{t('This link is not recognised.')}</small>}
                </Field>
              )
            })}
          </div>
        </details>

        <Reminders />
        </>}

        {current[0] === 'team' && <Team />}

        {current[0] === 'data' && <>
        <div className="card">
          <h2>{t('Backup and restore')}</h2>
          <p className="muted small">
            {t('Keep an extra copy of your data. Restoring replaces it for everyone.')}
          </p>
          <div className="row" style={{ marginTop: '.75rem' }}>
            <button
              className="primary"
              onClick={() => downloadFile(`church-planner-backup-${today()}.json`, JSON.stringify(db, null, 2), 'application/json')}
            >
              {t('Download backup')}
            </button>
            <button onClick={() => fileInput.current?.click()}>{t('Restore from backup')}</button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void restore(file)
                e.target.value = ''
              }}
            />
          </div>
        </div>

        <div className="card danger-zone">
          <h2>{t('Erase data')}</h2>
          <p className="muted small">{t('Clears everything for everyone. Download a backup first.')}</p>
          <div className="row" style={{ marginTop: '.75rem' }}>
            {import.meta.env.DEV && (
              <button
                onClick={() => {
                  if (!hasData || confirm(t('Replace your current data with the sample church?'))) setDB(sampleDB())
                }}
              >
                {t('Load sample data')}
              </button>
            )}
            <button
              className="danger"
              disabled={!hasData}
              onClick={() => {
                setEraseError('')
                setErasing(true)
              }}
            >
              {t('Erase all data')}
            </button>
          </div>
        </div>
        {erasing && (
          <Modal title={t('Erase all data')} onClose={() => setErasing(false)}>
            <form
              className="form"
              onSubmit={async (e) => {
                const pw = formData(e).erasePassword
                setEraseBusy(true)
                setEraseError('')
                // The server checks the password; it is not stored anywhere in the app.
                const { data, error } = await supabase.rpc('check_erase_password', { pw })
                setEraseBusy(false)
                if (error) return setEraseError(t('Could not check the password. You need to be online.'))
                if (data !== true) return setEraseError(t('That is not the erase password.'))
                setDB({ ...emptyDB(), churchName: db.churchName, currency: db.currency })
                setErasing(false)
                toast(t('All data was erased.'))
              }}
            >
              <p className="notice bad">{t('This erases ALL church data for everyone on the team. It cannot be undone unless you have a backup.')}</p>
              <Field label={t('Erase password')}>
                <input name="erasePassword" type="password" autoComplete="off" required autoFocus />
              </Field>
              {eraseError && <p className="notice bad" role="alert">{eraseError}</p>}
              <div className="row">
                <button className="danger" disabled={eraseBusy}>{eraseBusy ? t('Checking…') : t('Erase everything')}</button>
                <button type="button" className="ghost" onClick={() => setErasing(false)}>{t('Cancel')}</button>
              </div>
            </form>
          </Modal>
        )}
        </>}
      </div>
    </>
  )
}
