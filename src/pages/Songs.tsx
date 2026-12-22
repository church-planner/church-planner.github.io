import Playlists from './Playlists'
import { useIsAdmin } from '../auth'
import { youtubeThumb } from '../logic/embed'
import { nextSetlist, songUsage, type Usage } from '../logic/library'
import { lookupTrack, trackId, trackLink, type Recording } from '../logic/recording'
import { lyricsSearch, spotifyCover } from '../logic/song'
import { Fragment, useEffect, useState } from 'react'
import { t } from '../i18n'
import { remove, save, uid, update, useDB } from '../store'
import type { Song } from '../types'
import { Empty, Field, Header, Modal, SongLink, fmtDate, formData, fullName, today } from '../ui'
import { embedFor } from '../logic/embed'
import { songTarget } from '../logic/song'
import { play, usePlaying } from '../Player'

const blank = (): Song => ({ id: uid(), title: '', author: '', key: '', bpm: '', ccli: '', notes: '', link: '', lead: '', timeSignature: '' })

export default function Songs({ playlists, id }: { playlists: boolean; id?: string }) {
  if (id && !playlists) return <SongDetail id={id} />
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
  const admin = useIsAdmin()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'soon' | 'nokey'>('all')
  const [showAll, setShowAll] = useState(false)
  const [editing, setEditing] = useState<Song | null>(null)

  const usage = songUsage(db.plans, today())
  const set = nextSetlist(db.plans, db.songs, today())
  const needle = q.trim().toLowerCase()
  const soon = db.songs.filter((s) => usage.get(s.id)?.next)
  const noKey = db.songs.filter((s) => !s.key)
  const list = (filter === 'soon' ? soon : filter === 'nokey' ? noKey : db.songs)
    .filter((s) => !needle || `${s.title} ${s.artist ?? ''} ${s.author} ${s.lead ?? ''}`.toLowerCase().includes(needle))
    // Coming up reads in the order the songs will be sung; everything else is A to Z.
    .sort((a, b) => (filter === 'soon' ? (usage.get(a.id)?.next ?? '').localeCompare(usage.get(b.id)?.next ?? '') : 0) || a.title.localeCompare(b.title))
  const shown = showAll || needle ? list : list.slice(0, FIRST)
  // A to Z headings and a jump strip, only where the list is alphabetical and long enough to need them.
  const lettered = filter !== 'soon' && !needle && list.length > FIRST
  const letters = lettered ? [...new Set(list.map((s) => initial(s.title)))] : []
  const jump = (letter: string) => {
    setShowAll(true)
    setTimeout(() => document.getElementById(`songs-${letter}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }
  const pick = (f: typeof filter) => {
    setFilter(f)
    setShowAll(false)
  }

  return (
    <>
      <Header title={t('Songs')}>
        <button className="primary admin-only" onClick={() => setEditing(blank())}>
          {t('Add song')}
        </button>
      </Header>

      <div className="song-tools">
        <input type="search" placeholder={t('Search title, artist or singer')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => pick('all')}>
            {t('All')} <span className="count quiet">{db.songs.length}</span>
          </button>
          <button className={filter === 'soon' ? 'on' : ''} onClick={() => pick('soon')}>
            {t('Coming up')} <span className="count quiet">{soon.length}</span>
          </button>
          {admin && (
            <button className={filter === 'nokey' ? 'on' : ''} onClick={() => pick('nokey')}>
              {t('No key yet')} <span className="count quiet">{noKey.length}</span>
            </button>
          )}
        </div>
      </div>

      {set && !needle && filter === 'all' && (
        <a className="next-set" href={`#/services/${set.plan.id}`}>
          <span className="next-set-art" aria-hidden="true">
            {set.songs.slice(0, 3).map((x, i) => <SongCover key={x.id + i} url={x.cover} link={x.link} title={x.title} />)}
          </span>
          <span className="grow">
            <small>{t('Songs to practise')}</small>
            <strong>{set.plan.title} · {fmtDate(set.plan.date, { weekday: 'short', month: 'short', day: 'numeric' })}</strong>
            <span className="next-set-titles">{set.songs.map((x) => x.title).join(' · ')}</span>
          </span>
          <span aria-hidden="true">→</span>
        </a>
      )}

      {lettered && (
        <nav className="az-strip" aria-label={t('Jump to a letter')}>
          {letters.map((l) => (
            <button key={l} type="button" onClick={() => jump(l)}>{l}</button>
          ))}
        </nav>
      )}

      <div className="card song-list">
        {list.length === 0 ? (
          <Empty>{db.songs.length === 0 ? t('No songs yet.') : filter === 'soon' && !needle ? t('No songs are on an upcoming service yet.') : t('No matches.')}</Empty>
        ) : (
          <ul className={lettered ? 'song-rows two lettered' : 'song-rows two'}>
            {shown.map((s, i) => {
              const l = initial(s.title)
              return (
                <Fragment key={s.id}>
                  {lettered && (i === 0 || initial(shown[i - 1].title) !== l) && (
                    <li className="letter-head" id={`songs-${l}`}>{l}</li>
                  )}
                  <SongRow song={s} usage={usage.get(s.id)} />
                </Fragment>
              )
            })}
          </ul>
        )}
      </div>
      {shown.length < list.length && (
        <button className="ghost on-photo" style={{ marginTop: '.6rem' }} onClick={() => setShowAll(true)}>
          {t('Show all {n}', { n: list.length })}
        </button>
      )}

      {editing && <SongEditor song={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

/** The add / edit form, shared by the library and the song page. */
function SongEditor({ song: editing, onClose, onDelete }: { song: Song; onClose: () => void; onDelete?: () => void }) {
  const db = useDB()
  const [loadingTrack, setLoadingTrack] = useState(false)
  const isNew = !db.songs.some((s) => s.id === editing.id)
  const setEditing = (_: null) => onClose()
  return (
    <>
        <Modal title={isNew ? t('Add song') : t('Edit song')} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              const fields = formData(e)
              const id = trackId(fields.link)
              if (id) fields.link = trackLink(id)
              save('songs', { ...editing, ...fields })
              setEditing(null)
            }}
          >
            <RecordingFields key={editing.id} song={editing} setBusy={setLoadingTrack} busy={loadingTrack} />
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
                      onDelete?.()
                    }
                  }}
                >
                  {t('Delete')}
                </button>
              )}
              <button disabled={loadingTrack} className="primary">{t('Save')}</button>
            </div>
          </form>
        </Modal>
    </>
  )
}

const dayNumber = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000

/** One song on its own page: what to know before singing it, where to hear it, and when it is sung. */
function SongDetail({ id }: { id: string }) {
  const db = useDB()
  const playing = usePlaying()
  const [editing, setEditing] = useState(false)
  const [words, setWords] = useState<string | null>(null)
  const admin = useIsAdmin()
  const s = db.songs.find((x) => x.id === id)
  if (!s)
    return (
      <Empty>
        {t('Song not found.')} <a href="#/songs">{t('Back to songs')}</a>
      </Empty>
    )
  const now = today()
  const uses = db.plans.filter((p) => p.items.some((i) => i.songId === s.id)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const ahead = uses.filter((p) => p.date >= now)
  const past = uses.filter((p) => p.date < now).reverse()
  const next = ahead[0]
  const days = next ? dayNumber(next.date) - dayNumber(now) : 0
  const target = songTarget(s.link)
  const embed = target ? embedFor(target.href) : null
  const facts = [['key', t('Key')], ['bpm', t('BPM')], ['timeSignature', t('Time')]] as const
  // Administrators fill these in right on the page; everyone else sees only what is known.
  const setFact = (field: (typeof facts)[number][0], value: string) =>
    update((d) => {
      const target = d.songs.find((x) => x.id === s.id)
      if (target) target[field] = value.trimStart().slice(0, 8)
    })
  const useRow = (p: (typeof uses)[number]) => {
    const leadId = p.items.find((i) => i.songId === s.id)?.leadId
    const lead = db.people.find((x) => x.id === leadId)?.firstName.trim()
    return (
      <a key={p.id} className="use-row" href={`#/services/${p.id}`}>
        <span className="next-date sm"><small>{fmtDate(p.date, { month: 'short' })}</small><b>{fmtDate(p.date, { day: 'numeric' })}</b></span>
        <span><strong>{p.title}</strong><small>{[fmtDate(p.date, { weekday: 'long' }), lead && t('Led by {name}', { name: lead })].filter(Boolean).join(' · ')}</small></span>
      </a>
    )
  }
  const credits = (!!s.author && s.author !== s.artist) || !!s.ccli
  const lyricsDirty = words !== null && words.replace(/\r\n/g, '\n').trim() !== (s.lyrics ?? '')
  const saveLyrics = () => {
    const text = (words ?? '').replace(/\r\n/g, '\n').trim().slice(0, 12000)
    update((d) => {
      const target = d.songs.find((x) => x.id === s.id)
      if (!target) return
      if (text) target.lyrics = text
      else delete target.lyrics
    })
    setWords(null)
  }

  return (
    <>
      <Header title={s.title} sub={s.artist || s.author}>
        <a className="btn" href="#/songs">← {t('All songs')}</a>
        <button className="admin-only" onClick={() => setEditing(true)}>{t('Edit song')}</button>
      </Header>

      <div className="card song-hero">
        <SongCover url={s.cover} link={s.link} title={s.title} />
        <div className="grow">
          <span className="eyebrow">
            {next ? (days === 0 ? t('Sung today') : days === 1 ? t('Sung tomorrow') : t('Sung in {n} days', { n: days })) : past[0] ? t('Last sung {date}', { date: fmtDate(past[0].date, { month: 'short', day: 'numeric' }) }) : t('Not sung yet')}
          </span>
          <div className="song-facts">
            {facts.map(([field, label]) =>
              admin ? (
                <label key={field}>
                  <small>{label}</small>
                  <input value={s[field] ?? ''} placeholder="—" maxLength={8} inputMode={field === 'bpm' ? 'numeric' : undefined} aria-label={label} onChange={(e) => setFact(field, e.target.value)} />
                </label>
              ) : s[field] ? (
                <span key={field}><small>{label}</small><strong>{s[field]}</strong></span>
              ) : null,
            )}
            {s.lead ? (
              <span><small>{t('Lead')}</small><strong>{s.lead}</strong></span>
            ) : (
              admin && <button className="ghost sm fact-add" onClick={() => setEditing(true)}>+ {t('Lead')}</button>
            )}
          </div>
        </div>
        <div className="song-actions">
          {embed && (
            <button className="primary" onClick={() => playing?.src !== embed.src && play(embed)}>▶ {t('Play here')}</button>
          )}
          {target && (
            <a className="btn" href={target.href} target="_blank" rel="noopener noreferrer">{t('Open in {name}', { name: t(target.label) })}</a>
          )}
          {!target && (admin ? <button onClick={() => setEditing(true)}>+ {t('Add a link to listen')}</button> : <span className="fact wait">{t('No link to listen yet')}</span>)}
          {s.lyrics || admin
            ? <button onClick={() => document.getElementById('lyrics')?.scrollIntoView({ behavior: 'smooth' })}>{t('Lyrics')}</button>
            : <a className="btn" href={lyricsSearch(s)} target="_blank" rel="noopener noreferrer">{t('Lyrics')}</a>}
        </div>
      </div>

      <div className="two-col song-cols">
        <div className="stack">
          {(s.notes || credits || admin) && (
            <div className="card">
              <div className="spread">
                <h2>{t('Rehearsal notes')}</h2>
                {admin && <button className="sm" onClick={() => setEditing(true)}>{s.notes ? t('Edit') : t('Add notes')}</button>}
              </div>
              {s.notes ? <p className="song-notes">{s.notes}</p> : <p className="muted">{t('No notes for this song yet.')}</p>}
              {credits && (
                <dl className="kv song-credits">
                  {s.author && s.author !== s.artist && (<><dt>{t('Author')}</dt><dd>{s.author}</dd></>)}
                  {s.ccli && (<><dt>CCLI</dt><dd>{s.ccli}</dd></>)}
                </dl>
              )}
            </div>
          )}
          <div className="card lyrics-card" id="lyrics">
            <div className="spread">
              <h2>{t('Lyrics')}</h2>
              <div className="row">
                {!s.lyrics && <a className="btn sm" href={lyricsSearch(s)} target="_blank" rel="noopener noreferrer">{t('Find the lyrics online')}</a>}
              </div>
            </div>
            {admin ? (
              <>
                <textarea
                  className="lyrics-box"
                  rows={Math.min(Math.max((words ?? s.lyrics ?? '').split('\n').length + 1, 6), 40)}
                  maxLength={12000}
                  value={words ?? s.lyrics ?? ''}
                  onChange={(e) => setWords(e.target.value)}
                  placeholder={t('Type or paste the words here')}
                  aria-label={t('Lyrics')}
                />
                {lyricsDirty ? (
                  <div className="spread lyrics-save">
                    <button onClick={() => setWords(null)}>{t('Cancel')}</button>
                    <button className="primary" onClick={saveLyrics}>{t('Save')}</button>
                  </div>
                ) : (
                  <p className="muted small">{t('Everyone on the team can read these. Only add words your church is allowed to display.')}</p>
                )}
              </>
            ) : s.lyrics ? <p className="song-lyrics">{s.lyrics}</p> : <p className="muted">{t('No lyrics saved for this song yet.')}</p>}
          </div>
        </div>
        <div className="card">
          <h2>{t('On the schedule')}</h2>
          {uses.length === 0 && <p className="muted">{t('Not on any service yet.')}</p>}
          {ahead.length > 0 && (<><span className="label">{t('Coming up')}</span>{ahead.slice(0, 4).map(useRow)}</>)}
          {past.length > 0 && (<><span className="label">{t('Sung before ({n})', { n: past.length })}</span>{past.slice(0, 3).map(useRow)}</>)}
        </div>
      </div>
      {editing && <SongEditor song={s} onClose={() => setEditing(false)} onDelete={() => (location.hash = '#/songs')} />}
    </>
  )
}

const FIRST = 20

/** The heading a title files under: its first letter without accents, or # for anything else. */
function initial(title: string): string {
  const c = title.trim().normalize('NFD').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase()
  return /[A-Z]/.test(c) ? c : '#'
}

/** One song: picture, title, artist, what we know about it, and the play button. */
function SongRow({ song: s, n, usage }: { song: Song; n?: number; usage?: Usage }) {
  const when = usage?.next
    ? t('On {date}', { date: fmtDate(usage.next, { month: 'short', day: 'numeric' }) })
    : usage?.last
      ? t('Last sung {date}', { date: fmtDate(usage.last, { month: 'short', day: 'numeric' }) })
      : ''
  const facts = [s.bpm && `${s.bpm} ${t('BPM')}`, s.lead, when].filter(Boolean).join(' · ')
  return (
    <li className={usage?.next ? 'soon' : undefined}>
      <a className="song-main" href={`#/songs/${s.id}`}>
        {n && <span className="num">{n}</span>}
        <SongCover url={s.cover} link={s.link} title={s.title} />
        <span className="song-text">
          <strong>{s.title}</strong>
          <small>{s.artist || s.author || '\u00a0'}</small>
          {facts && <small className="facts">{facts}</small>}
        </span>
      </a>
      {s.key && <b className="key">{s.key}</b>}
      <SongLink url={s.link} />
    </li>
  )
}

function SongCover({ url, link, title }: { url?: string; link?: string; title?: string }) {
  const [missing, setMissing] = useState('')
  const src = spotifyCover(url) ?? youtubeThumb(link)
  if (src && src !== missing)
    return <img className="song-cover" src={src} referrerPolicy="no-referrer" alt="" loading="lazy" onError={() => setMissing(src)} />
  if (title === undefined) return null
  // No picture: a tile with the first letter, tinted from the title so it stays the same each time.
  let h = 0
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) % 360
  return (
    <span className="song-cover tile" style={{ background: `hsl(${h} 38% 88%)`, color: `hsl(${h} 45% 30%)` }} aria-hidden="true">
      {title.trim().charAt(0).toUpperCase() || '♪'}
    </span>
  )
}

function RecordingFields({ song, busy, setBusy }: { song: Song; busy: boolean; setBusy: (value: boolean) => void }) {
  const admin = useIsAdmin()
  const [url, setUrl] = useState(song.link ?? '')
  const [manual, setManual] = useState<Recording>({})
  const [result, setResult] = useState<Recording>({})

  const id = trackId(url)
  const original = trackId(song.link ?? '')
  const same = id === original
  const cover = result.cover || (same ? spotifyCover(song.cover) : '')

  useEffect(() => {
    if (!admin || !id) return
    const ctl = new AbortController()
    let active = true
    setBusy(true)
    const timer = window.setTimeout(() => ctl.abort(), 8000)
    void lookupTrack(id, ctl.signal, data => {
      if (active) setResult(old => ({ ...old, ...data, title: old.title || data.title }))
    }).finally(() => {
      window.clearTimeout(timer)
      if (active) setBusy(false)
    })
    return () => {
      active = false
      setBusy(false)
      ctl.abort()
      window.clearTimeout(timer)
    }
  }, [id, admin, setBusy])

  const field = (name: 'title' | 'artist' | 'key' | 'bpm') => ({
    name,
    value: manual[name] ?? ((name === 'artist' && !same ? '' : song[name]) || result[name] || ''),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const text = e.target.value
      setManual(current => ({ ...current, [name]: text }))
    },
  })

  return (
    <>
      <div className="full">
        <Field label={t('Link to listen (Spotify, Apple Music or YouTube)')}>
          <input name="link" type="url" inputMode="url" placeholder="https://…" autoFocus={admin} value={url}
            onChange={e => {
              const value = e.target.value
              if (id !== trackId(value)) {
                setResult({})
                setBusy(false)
              }
              setUrl(value)
            }} />
        </Field>
      </div>
      <input type="hidden" name="cover" value={cover || ''} />
      <div className="full recording-info">
        <SongCover url={cover} />
        <div>
          <Field label={t('Title')}><input {...field('title')} required /></Field>
          <Field label={t('Artist')}><input {...field('artist')} /></Field>
        </div>
      </div>
      <Field label={t('Key we sing it in')}><input {...field('key')} /></Field>
      <Field label={t('Tempo (BPM)')}><input {...field('bpm')} inputMode="numeric" /></Field>
      {admin && id && <div role="status" className="full muted small">
        {busy ? t('Looking up this recording…') :
          result.key && result.bpm ? t('Recording key and BPM from ReccoBeats. Adjust for your choir.') :
          t('Some details are unavailable. You can fill them in manually.')}
      </div>}
      <div className="full">
        <Field label={t('Author')}><input name="author" defaultValue={song.author} /></Field>
      </div>
    </>
  )
}
