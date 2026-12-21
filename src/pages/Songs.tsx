import Playlists from './Playlists'
import { useState } from 'react'
import { t } from '../i18n'
import { remove, save, uid, useDB } from '../store'
import type { Song } from '../types'
import { Empty, Field, Header, Modal, SongLink, fmtDate, formData, fullName } from '../ui'

const blank = (): Song => ({ id: uid(), title: '', author: '', key: '', bpm: '', ccli: '', notes: '', link: '', lead: '', timeSignature: '' })

export default function Songs({ playlists }: { playlists: boolean }) {
  return (
    <>
      <nav className="library-switch" aria-label={t('Songs')}>
        <a href="#/songs" aria-current={!playlists ? 'page' : undefined}>{t('Songs')}</a>
        <a href="#/songs/playlists" aria-current={playlists ? 'page' : undefined}>{t('Playlists')}</a>
      </nav>
      {playlists ? <Playlists /> : <SongLibrary />}
    </>
  )
}

function SongLibrary() {
  const db = useDB()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Song | null>(null)
  const isNew = editing ? !db.songs.some((s) => s.id === editing.id) : false

  // Most recent plan date each song was scheduled in, and how many times.
  const usage = new Map<string, { count: number; last: string }>()
  for (const plan of db.plans)
    for (const item of plan.items)
      if (item.songId) {
        const u = usage.get(item.songId) ?? { count: 0, last: '' }
        usage.set(item.songId, { count: u.count + 1, last: plan.date > u.last ? plan.date : u.last })
      }

  const needle = q.trim().toLowerCase()
  const list = db.songs
    .filter((s) => !needle || `${s.title} ${s.author}`.toLowerCase().includes(needle))
    .sort((a, b) => a.title.localeCompare(b.title))

  return (
    <>
      <Header title={t('Songs')}>
        <button className="primary admin-only" onClick={() => setEditing(blank())}>
          {t('Add song')}
        </button>
      </Header>
      <div className="row" style={{ marginBottom: '1rem' }}>
        <input className="grow" placeholder={t('Search title or author')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="card table-wrap song-library">
        {list.length === 0 ? (
          <Empty>{db.songs.length ? t('No matches.') : t('No songs yet.')}</Empty>
        ) : (
          <>
          <ul className="mobile-songs">
            {list.map(s => (
              <li key={s.id}>
                <button onClick={() => setEditing(s)}>
                  <strong>{s.title}</strong>
                  <small>{[s.author, s.bpm && s.bpm + ' ' + t('BPM'), s.lead].filter(Boolean).join(' · ')}</small>
                </button>
                {s.key && <b>{s.key}</b>}
                <SongLink url={s.link} />
              </li>
            ))}
          </ul>
          <table>
            <thead>
              <tr>
                <th>{t('Title')}</th>
                <th>{t('Author')}</th>
                <th>{t('Key')}</th>
                <th>{t('BPM')}</th>
                <th>{t('Lead')}</th>
                <th>{t('Listen')}</th>
                <th>{t('Last scheduled')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} className="click" onClick={() => setEditing(s)}>
                  <td>
                    <strong>{s.title}</strong>
                  </td>
                  <td>{s.author}</td>
                  <td>{s.key}</td>
                  <td>{s.bpm}</td>
                  <td>{s.lead}</td>
                  <td>
                    <SongLink url={s.link} />
                  </td>
                  <td>{fmtDate(usage.get(s.id)?.last ?? '') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></>
        )}
      </div>

      {editing && (
        <Modal title={isNew ? t('Add song') : t('Edit song')} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              save('songs', { ...editing, ...formData(e) })
              setEditing(null)
            }}
          >
            <div className="full">
              <Field label={t('Title')}>
                <input name="title" defaultValue={editing.title} required autoFocus />
              </Field>
            </div>
            <div className="full">
              <Field label={t('Author')}>
                <input name="author" defaultValue={editing.author} />
              </Field>
            </div>
            <Field label={t('Key we sing it in')}>
              <input name="key" defaultValue={editing.key} />
            </Field>
            <Field label={t('Tempo (BPM)')}>
              <input name="bpm" inputMode="numeric" defaultValue={editing.bpm} />
            </Field>
            <Field label={t('Lead singer')}>
              <input name="lead" list="lead-names" defaultValue={editing.lead ?? ''} />
              <datalist id="lead-names">
                {db.people.filter((p) => p.status !== 'inactive').map((p) => (
                  <option key={p.id} value={fullName(p)} />
                ))}
              </datalist>
            </Field>
            <Field label={t('Time signature')}>
              <input name="timeSignature" placeholder="4/4" defaultValue={editing.timeSignature ?? ''} />
            </Field>
            <div className="full">
              <Field label={t('Link to listen (Spotify, Apple Music or YouTube)')}>
                <input name="link" type="url" inputMode="url" placeholder="https://…" defaultValue={editing.link ?? ''} />
              </Field>
            </div>
            <div className="full">
              <Field label={t('CCLI number')}>
                <input name="ccli" defaultValue={editing.ccli} />
              </Field>
            </div>
            <div className="full">
              <Field label={t('Rehearsal notes (arrangement, parts, what to watch for)')}>
                <textarea name="notes" rows={3} defaultValue={editing.notes} />
              </Field>
            </div>
            <div className="form-actions">
              {isNew ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (confirm(t('Delete "{title}"? Past plans keep the song title.', { title: editing.title }))) {
                      remove('songs', editing.id)
                      setEditing(null)
                    }
                  }}
                >
                  {t('Delete')}
                </button>
              )}
              <button className="primary">{t('Save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
