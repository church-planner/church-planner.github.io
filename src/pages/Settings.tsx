import { useRef } from 'react'
import { sampleDB } from '../seed'
import { useIsAdmin } from '../auth'
import { emptyDB, setDB, update, useDB } from '../store'
import type { DB } from '../types'
import { Field, Header, downloadFile, toast, today } from '../ui'
import Account from './Account'
import Install from './Install'
import Reminders from './Reminders'
import Team from './Team'

const ARRAYS = ['people', 'songs', 'teams', 'plans', 'groups', 'events', 'checkins', 'funds', 'donations'] as const

export default function Settings() {
  const db = useDB()
  const admin = useIsAdmin()
  const fileInput = useRef<HTMLInputElement>(null)
  const hasData = ARRAYS.some((k) => k !== 'funds' && db[k].length > 0)

  const restore = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as Partial<DB>
      if (!ARRAYS.every((k) => Array.isArray(data[k]))) throw new Error('missing collections')
      if (!confirm('Replace the shared church data, for everyone, with the contents of that backup?')) return
      setDB({ ...emptyDB(), ...data })
    } catch {
      toast('That file is not a Church Planner backup.')
    }
  }

  if (!admin)
    return (
      <>
        <Header title="Account" sub="You have view-only access. An administrator manages the church's data." />
        <div className="stack" style={{ maxWidth: 640 }}>
          <Account />
          <Install />
        </div>
      </>
    )

  return (
    <>
      <Header title="Settings" />
      <div className="stack" style={{ maxWidth: 640 }}>
        <div className="card">
          <h2>Church</h2>
          <div className="form">
            <Field label="Church name">
              <input value={db.churchName} onChange={(e) => update((d) => (d.churchName = e.target.value))} />
            </Field>
            <Field label="Currency code (USD, EUR, KES, NGN, RWF…)">
              <input
                value={db.currency}
                maxLength={3}
                onChange={(e) => update((d) => (d.currency = e.target.value.toUpperCase()))}
              />
            </Field>
          </div>
        </div>

        <Account />

        <Install />

        <Team />

        <Reminders />

        <div className="card">
          <h2>Backup and restore</h2>
          <p className="muted small">
            Your data is saved to your church's shared database and synced to everyone on the team. A downloaded
            backup is an extra copy you keep yourself. Restoring replaces the shared data for everyone.
          </p>
          <div className="row" style={{ marginTop: '.75rem' }}>
            <button
              className="primary"
              onClick={() => downloadFile(`church-planner-backup-${today()}.json`, JSON.stringify(db, null, 2), 'application/json')}
            >
              Download backup
            </button>
            <button onClick={() => fileInput.current?.click()}>Restore from backup</button>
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

        <div className="card">
          <h2>Sample data</h2>
          <p className="muted small">Load an example church to explore every module, or clear everything to start fresh.</p>
          <div className="row" style={{ marginTop: '.75rem' }}>
            <button
              onClick={() => {
                if (!hasData || confirm('Replace your current data with the sample church?')) setDB(sampleDB())
              }}
            >
              Load sample data
            </button>
            <button
              className="danger"
              disabled={!hasData}
              onClick={() => {
                if (confirm('Erase ALL church data for everyone on the team? This cannot be undone unless you have a backup.'))
                  setDB({ ...emptyDB(), churchName: db.churchName, currency: db.currency })
              }}
            >
              Erase all data
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
