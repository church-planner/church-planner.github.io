import { useCallback, useEffect, useState } from 'react'
import { Shell } from '../AuthScreens'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { save, uid, useDB } from '../store'
import type { Person } from '../types'
import { Empty, Field, Header, formData, toast } from '../ui'

const PARTS = ['Soprano', 'Alto', 'Tenor', 'Bass', 'Not sure']

/** The public page anyone can open, signed in or not, to ask for an audition. */
export function AuditionForm() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  if (sent)
    return (
      <Shell title={t('Thank you')} sub={t('Your audition request was sent. A choir leader will contact you by email or phone.')}>
        <button className="ghost sm wait-out" onClick={() => setSent(false)}>{t('Send another request')}</button>
      </Shell>
    )
  return (
    <Shell title={t('Audition for the choir')} sub={t('Tell us a little about you. It takes two minutes.')}>
      <form
        className="stack audition-form"
        onSubmit={async (e) => {
          const f = formData(e)
          // A hidden box people never see: only a robot fills it in.
          if (f.website) return setSent(true)
          setBusy(true)
          setError('')
          const { error } = await supabase.rpc('submit_audition', {
            first_name: f.firstName, last_name: f.lastName, email: f.email, phone: f.phone, voice: f.voice,
            instrument: f.instrument, experience: f.experience, link: f.link.trim(), note: f.note,
          })
          setBusy(false)
          if (error) setError(/fetch|network/i.test(error.message) ? t('Could not send. Check your connection and try again.') : error.message)
          else {
            setSent(true)
            // Tell the administrators by email; the request is already saved if this fails.
            void supabase.functions.invoke('audition-notify', { body: {} }).catch(() => {})
          }
        }}
      >
        <div className="audition-two">
          <Field label={t('First name')}>
            <input name="firstName" maxLength={60} autoComplete="given-name" required />
          </Field>
          <Field label={t('Last name')}>
            <input name="lastName" maxLength={60} autoComplete="family-name" />
          </Field>
        </div>
        <Field label={t('Email')}>
          <input name="email" type="email" maxLength={254} autoComplete="email" required />
        </Field>
        <Field label={t('Phone (optional)')}>
          <input name="phone" type="tel" maxLength={30} autoComplete="tel" />
        </Field>
        <Field label={t('Your voice')}>
          <select name="voice" defaultValue="">
            <option value="">{t('I do not sing')}</option>
            {PARTS.map((v) => <option key={v} value={v}>{t(v)}</option>)}
          </select>
        </Field>
        <Field label={t('Instruments you play (optional)')}>
          <input name="instrument" maxLength={120} placeholder={t('e.g. Keys, Guitar, Drums')} />
        </Field>
        <Field label={t('Your experience')}>
          <textarea name="experience" rows={3} maxLength={1500} placeholder={t('Where have you sung or played before? For how long?')} />
        </Field>
        <Field label={t('Link to a recording (optional)')}>
          <input name="link" type="url" maxLength={300} pattern="https://.+" placeholder="https://" />
        </Field>
        <Field label={t('Anything else we should know? (optional)')}>
          <textarea name="note" rows={2} maxLength={1500} />
        </Field>
        <input className="audition-trap" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? t('Sending…') : t('Send my request')}</button>
        <p className="code-hint">{t('Only the choir leaders see your answers.')}</p>
      </form>
    </Shell>
  )
}

interface Audition {
  id: string
  created_at: string
  first_name: string
  last_name: string
  email: string
  phone: string
  voice: string
  instrument: string
  experience: string
  link: string
  note: string
  status: 'new' | 'accepted' | 'declined'
}

const LINK = `${location.origin}${location.pathname}#/audition`

/** How many audition requests are still waiting for an answer (admins only; 0 for everyone else). */
export function useNewAuditions(admin: boolean, refresh = '') {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!admin) return
    void supabase.from('auditions').select('id', { count: 'exact', head: true }).eq('status', 'new').then(({ count }) => setN(count ?? 0))
  }, [admin, refresh])
  return admin ? n : 0
}

/** Admin-only list of the requests the public form collected. */
export default function Auditions() {
  const db = useDB()
  const [list, setList] = useState<Audition[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<'new' | 'all'>('new')

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('auditions').select('*').order('created_at', { ascending: false })
    if (error) setError(error.message)
    else {
      setError('')
      setList(data as Audition[])
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const setStatus = async (a: Audition, status: Audition['status']) => {
    const { error } = await supabase.from('auditions').update({ status }).eq('id', a.id)
    if (error) return toast(error.message)
    await load()
  }
  const accept = async (a: Audition) => {
    const known = db.people.some((p) => p.email.trim().toLowerCase() === a.email)
    if (!known) {
      const person: Person = {
        id: uid(), firstName: a.first_name, lastName: a.last_name, email: a.email, phone: a.phone, birthdate: '', status: 'member', household: '',
        notes: [a.experience, a.note, a.link].filter(Boolean).join('\n'), voice: a.voice === 'Not sure' ? '' : a.voice, instrument: a.instrument,
      }
      save('people', person)
    }
    await setStatus(a, 'accepted')
    toast(known ? t('{name} is already in People. Marked as accepted.', { name: a.first_name }) : t('{name} was added to People. Invite them from Settings → Team so they can sign in.', { name: a.first_name }))
  }
  const remove = async (a: Audition) => {
    if (!confirm(t('Delete the request from {name}?', { name: `${a.first_name} ${a.last_name}`.trim() }))) return
    const { error } = await supabase.from('auditions').delete().eq('id', a.id)
    if (error) return toast(error.message)
    await load()
  }

  const fresh = (list ?? []).filter((a) => a.status === 'new')
  const shown = filter === 'new' ? fresh : list ?? []
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <>
      <Header title={t('Auditions')} sub={t('People who asked to join the choir.')}>
        <a className="btn" href="#/people">← {t('All people')}</a>
      </Header>

      <div className="card audition-share">
        <span className="eyebrow">{t('The form to share')}</span>
        <p>{t('Anyone with this link can fill in the form. They do not need an account.')}</p>
        <div className="row">
          <input className="grow" readOnly value={LINK} aria-label={t('Link to the audition form')} onFocus={(e) => e.target.select()} />
          <button className="primary" onClick={() => void navigator.clipboard.writeText(LINK).then(() => toast(t('Link copied.')), () => toast(t('Could not copy. Select the link and copy it by hand.')))}>
            {t('Copy link')}
          </button>
          <a className="btn" href="#/audition" target="_blank" rel="noopener">{t('Open the form')}</a>
        </div>
      </div>

      <div className="card">
        <div className="spread">
          <div className="seg">
            <button className={filter === 'new' ? 'on' : ''} onClick={() => setFilter('new')}>{t('To answer')} <span className="count quiet">{fresh.length}</span></button>
            <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>{t('All')} <span className="count quiet">{list?.length ?? 0}</span></button>
          </div>
          <button className="sm" onClick={() => void load()}>{t('Refresh')}</button>
        </div>
        {error && <p className="notice bad">{error}</p>}
        {list && shown.length === 0 && <Empty>{filter === 'new' ? t('No requests waiting. Share the link above to receive some.') : t('No requests yet.')}</Empty>}
        <ul className="audition-list">
          {shown.map((a) => (
            <li key={a.id}>
              <div className="spread">
                <strong>{`${a.first_name} ${a.last_name}`.trim()}</strong>
                <span className={a.status === 'accepted' ? 'fact ok' : a.status === 'declined' ? 'fact bad' : 'fact wait'}>
                  {a.status === 'accepted' ? t('Accepted') : a.status === 'declined' ? t('Declined') : t('New')}
                </span>
              </div>
              <div className="audition-meta">
                <span>{day(a.created_at)}</span>
                <a href={`mailto:${a.email}`}>{a.email}</a>
                {a.phone && <a href={`tel:${a.phone}`}>{a.phone}</a>}
              </div>
              <div className="plan-times">
                {a.voice && <span><small>{t('Voice')}</small><strong>{t(a.voice)}</strong></span>}
                {a.instrument && <span><small>{t('Instruments')}</small><strong>{a.instrument}</strong></span>}
              </div>
              {a.experience && <p className="audition-text">{a.experience}</p>}
              {a.note && <p className="audition-text muted">{a.note}</p>}
              {/^https:\/\//i.test(a.link) && (
                <a className="more-link" href={a.link} target="_blank" rel="noopener noreferrer nofollow">{t('Listen to their recording')} →</a>
              )}
              <div className="row audition-actions">
                {a.status !== 'accepted' && <button className="primary sm" onClick={() => void accept(a)}>{t('Accept and add to People')}</button>}
                {a.status === 'new' && <button className="sm" onClick={() => void setStatus(a, 'declined')}>{t('Decline')}</button>}
                <button className="ghost sm danger" onClick={() => void remove(a)}>{t('Delete')}</button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}
