import { choirAccess } from '../logic/choirAccess'
import { GifArt, StickerArt, StickerPicker } from './Stickers'
import { gifBody, gifFor, type Gif } from '../logic/gifs'
import { shrinkPhoto } from '../logic/photo'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useAuth, useIsAdmin } from '../auth'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { dayOf, latestFromOthers, linkify, mentionMatches, mentionParts, mentionQuery, seenBy, shortLink, talkColors, threads, type Read } from '../logic/chat'
import { embedFor } from '../logic/embed'
import { play } from '../Player'
import { syncNow, uid, useDB } from '../store'
import type { Message } from '../types'
import { Avatar, Header, fullName, toast, today } from '../ui'

export const SEEN_KEY = 'cp-chat-seen'

const when = (at: string) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })

/** "Today", "Yesterday" or the full date, for the line between days. */
function dayLabel(day: string) {
  const d = new Date(day + 'T00:00')
  const diff = Math.round((new Date(today() + 'T00:00').getTime() - d.getTime()) / 86400000)
  if (diff === 0) return t('Today')
  if (diff === 1) return t('Yesterday')
  return d.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })
}

/** Long messages are folded so one announcement does not fill the screen. */
const isLong = (text: string) => text.length > 420 || text.split('\n').length > 9

/** One conversation for the whole choir: everyone signed in can read, post and reply. */
export default function Chat() {
  const db = useDB()
  const auth = useAuth()
  const admin = useIsAdmin()
  const me = auth.status === 'member' ? auth.userId : ''
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [picker,setPicker] = useState(false)
  const [photo, setPhoto] = useState('')
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(60)
  const [open, setOpen] = useState<string[]>([])
  const [caret, setCaret] = useState(0)
  const [pick, setPick] = useState(0)
  const [hushed, hush] = useState(false)
  const [reads, setReads] = useState<Read[]>([])
  const [seenOpen, setSeenOpen] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)

  const all = threads(db.messages ?? [])
  const colors = talkColors(all)
  const tint = (id?: string) => (id && colors.has(id) ? ({ '--talk': colors.get(id) } as CSSProperties) : undefined)
  const list = all.slice(-shown)
  const room = db.people.filter((p) => choirAccess(db.groups,p) && p.photo).concat(db.people.filter((p) => choirAccess(db.groups,p) && !p.photo))
  // Typing "@" offers the choir's names; a name written that way is highlighted in the message.
  const names = [...new Set(room.map((p) => fullName(p).trim()).filter(Boolean))]
  const myName = (db.messages ?? []).find((m) => m.uid === me)?.by.trim().toLowerCase()
  const asked = hushed ? undefined : mentionQuery(text.slice(0, caret))
  const offered = asked === undefined ? [] : mentionMatches(asked, names)
  const mention = (name: string) => {
    const start = caret - asked!.length - 1
    const next = text.slice(0, start) + '@' + name + ' ' + text.slice(caret).replace(/^ /, '')
    setText(next)
    setCaret(start + name.length + 2)
    setPick(0)
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(start + name.length + 2, start + name.length + 2) })
  }
  const newest = latestFromOthers(db.messages ?? [], me)
  // Tell the others this person has read up to now, and learn who else has. Only while the chat is on screen.
  const count = (db.messages ?? []).length
  useEffect(() => {
    let alive = true
    const tick = async () => {
      if (document.visibilityState !== 'visible') return
      await supabase.rpc('mark_chat_read')
      const { data } = await supabase.rpc('chat_reads')
      if (alive && Array.isArray(data)) setReads(data as Read[])
    }
    void tick()
    const timer = setInterval(() => void tick(), 30000)
    document.addEventListener('visibilitychange', tick)
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [count])
  useEffect(() => {
    if (newest) localStorage.setItem(SEEN_KEY, newest)
  }, [newest])
  // Open on the latest messages, like any chat.
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [])
  // Away from the newest message: offer an arrow that jumps back down.
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (!end.current) return
    const watch = new IntersectionObserver(([e]) => setAway(!e.isIntersecting), { rootMargin: '0px 0px 500px 0px' })
    watch.observe(end.current)
    return () => watch.disconnect()
  }, [])
  // The message being answered was removed: stop replying to it.
  useEffect(() => {
    if (replyTo && !(db.messages ?? []).some((m) => m.id === replyTo.id)) setReplyTo(null)
  }, [db.messages, replyTo])

  async function send(sticker?: Gif) {
    if (busy) return false
    // A GIPHY sticker travels as a short text that names it; a photo is kept beside its message on the server.
    const shot = sticker ? '' : photo
    const body = sticker ? gifBody(sticker.gif) : text.trim()
    if (!body && !shot) return false
    setBusy(true)
    const reply_to = replyTo?.id ?? null
    // The choir gets a notification on their phones. The server works out who from the saved message.
    const tell = (id: string) => void supabase.functions.invoke('push', { body: { action: 'message', messageId: id } }).catch(() => {})
    let failed = ''
    if (shot) {
      const id = uid()
      const { error } = await supabase.rpc('post_chat_sticker', { msg_id: id, media: { image: shot, caption: '', effect: 'still', ms: 1000 }, reply_to })
      if (error) failed = error.message.includes('Too many stickers') ? t('You have sent the most pictures allowed for today. Try again tomorrow.') : error.message.includes('Too many') ? t('You are sending messages too quickly. Wait a moment.') : t('Could not send. Check your connection and try again.')
      else { setPhoto(''); tell(id) }
    }
    if (!failed && body) {
      const id = uid()
      const { error } = await supabase.rpc('post_message', { msg_id: id, body, reply_to })
      if (error) failed = error.message.includes('Too many') ? t('You are sending messages too quickly. Wait a moment.') : t('Could not send. Check your connection and try again.')
      else { if (!sticker) setText(''); tell(id) }
    }
    setBusy(false)
    if (failed) toast(failed)
    const wasReply = !!replyTo
    if (!failed) setReplyTo(null)
    await syncNow()
    if (!failed && !wasReply) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
    return !failed
  }

  async function choosePhoto(file?: File) {
    if (!file) return
    try { setPhoto(await shrinkPhoto(file)) }
    catch { toast(t('That picture could not be used. Try another one.')) }
  }

  async function removeMessage(m: Message) {
    if (!confirm(t('Delete this message?'))) return
    const { error } = await supabase.rpc('delete_message', { msg_id: m.id })
    if (error) toast(t('Could not delete the message.'))
    else void syncNow()
  }

  // A message only carries its author's name, so the photo is found by that name (or a first name nobody shares).
  const photoOf = (by: string) => {
    const who = by.trim().toLowerCase()
    const exact = db.people.filter((p) => fullName(p).trim().toLowerCase() === who)
    const match = exact.length ? exact : db.people.filter((p) => p.firstName.trim().toLowerCase() === who.split(/\s+/)[0])
    return match.length === 1 ? match[0].photo : undefined
  }

  const bubble = (m: Message, root: Message) => {
    const sticker = m.text === '[Sticker]'
    const gif = sticker ? undefined : gifFor(m.text)
    const parts = linkify(m.text)
    const playable = parts.map((p) => embedFor(p.url)).filter((e) => e !== null)
    const folded = isLong(m.text) && !open.includes(m.id)
    const ids = seenBy(m, reads)
    const author = reads.find((r) => r.user_id === m.uid)?.person_id
    const seen = room.filter((p) => ids.includes(p.id))
    const unseen = room.filter((p) => !ids.includes(p.id) && p.id !== author && (author || fullName(p).trim() !== m.by.trim()))
    return (
    <div className={m.uid === me ? 'msg mine' : 'msg'} key={m.id}>
      {m.uid !== me && <Avatar name={m.by} photo={photoOf(m.by)} />}
      <div className="msg-body">
        <div className="msg-head">
          <strong>{m.uid === me ? t('You') : m.by}</strong>
          <time dateTime={m.at}>{when(m.at)}</time>
        </div>
        {sticker ? <StickerArt id={m.id}/> : gif ? <GifArt id={gif}/> : <div className="bubble">
          <p className={folded ? 'folded' : undefined}>{parts.map((p, i) => p.url
            ? <a key={i} href={p.url} title={p.url} target="_blank" rel="noopener noreferrer nofollow">{shortLink(p.url)}</a>
            : mentionParts(p.text, names).map((piece, j) => piece.who
              ? <b key={`${i}-${j}`} className={piece.who.toLowerCase() === myName ? 'mention me' : 'mention'}>{piece.text}</b>
              : <span key={`${i}-${j}`}>{piece.text}</span>))}</p>
          {isLong(m.text) && (
            <button type="button" className="more" onClick={() => setOpen(folded ? [...open, m.id] : open.filter((x) => x !== m.id))}>
              {folded ? t('Show more') : t('Show less')}
            </button>
          )}
          {playable.length > 0 && (
            <div className="msg-play">
              {playable.map((e, i) => (
                <button key={i} type="button" className={`listen ${e.kind}`} onClick={() => play(e)}>
                  ▶ {t('Play')}
                </button>
              ))}
            </div>
          )}
        </div>}
        <div className="msg-actions">
          <button className="ghost sm" onClick={() => { setReplyTo(root); box.current?.focus() }}>{t('Reply')}</button>
          {(m.uid === me || admin) && <button className="ghost sm danger" onClick={() => void removeMessage(m)}>{t('Delete')}</button>}
          {seen.length > 0 && (
            <button className="ghost sm seen" aria-expanded={seenOpen === m.id} onClick={() => setSeenOpen(seenOpen === m.id ? '' : m.id)}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" /></svg>
              {t('Seen by {n}', { n: seen.length })}
            </button>
          )}
        </div>
        {seenOpen === m.id && seen.length > 0 && (
          <div className="seen-list">
            <p><b>{t('Seen')}</b>{seen.map((p) => <span key={p.id}><Avatar name={fullName(p)} photo={p.photo} />{p.firstName.trim()}</span>)}</p>
            {unseen.length > 0 && <p className="not-yet"><b>{t('Not yet')}</b>{unseen.map((p) => p.firstName.trim()).join(', ')}</p>}
          </div>
        )}
      </div>
    </div>
    )
  }

  return (
    <>
      <Header title={t('Chat')} />
      <div className="card chat">
        <header className="chat-band team-band">
          <span className="chat-faces" aria-hidden="true">
            {room.slice(0, 5).map((p) => <Avatar key={p.id} name={fullName(p)} photo={p.photo} />)}
            {room.length > 5 && <i>+{room.length - 5}</i>}
          </span>
          <div>
            <h2>{t('Choir room')}</h2>
            <p>{t('{n} people', { n: room.length })} · {t('Everyone can read and reply')}</p>
          </div>
        </header>
        {all.length > list.length && (
          <button className="ghost sm" onClick={() => setShown(shown + 60)}>{t('Show earlier messages')}</button>
        )}
        {!all.length && <p className="muted chat-empty">{t('No messages yet. Start the conversation.')}</p>}
        <div className="chat-list" aria-live="polite">
          {list.map(({ root, replies }, i) => (
            <section className={colors.has(root.id) ? 'thread talk' : 'thread'} style={tint(root.id)} key={root.id}>
              {(i === 0 || dayOf(list[i - 1].root.at) !== dayOf(root.at)) && <div className="day-line"><span>{dayLabel(dayOf(root.at))}</span></div>}
              {bubble(root, root)}
              {replies.length > 0 && <div className="replies">{replies.map((r) => bubble(r, root))}</div>}
            </section>
          ))}
        </div>
        <div ref={end} />
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send() }}>
          {away && (
            <button type="button" className="to-latest" aria-label={t('Go to the latest message')} title={t('Go to the latest message')} onClick={() => end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
            </button>
          )}
          {replyTo && (
            <div className={colors.has(replyTo.id) ? 'replying talk' : 'replying'} style={tint(replyTo.id)}>
              <span>{t('Replying to {name}', { name: replyTo.by })}</span>
              <button type="button" className="ghost sm" onClick={() => setReplyTo(null)}>{t('Cancel')}</button>
            </div>
          )}
          {offered.length > 0 && (
            <div className="mention-list" role="listbox" aria-label={t('People')}>
              {offered.map((name, i) => (
                <button type="button" key={name} role="option" aria-selected={i === pick} onMouseDown={(e) => e.preventDefault()} onClick={() => mention(name)}>
                  <Avatar name={name} photo={photoOf(name)} /> {name}
                </button>
              ))}
            </div>
          )}
          {photo && (
            <div className="photo-draft">
              <img src={photo} alt={t('Picture to send')} />
              <button type="button" className="ghost sm" disabled={busy} onClick={() => setPhoto('')}>{t('Remove')}</button>
            </div>
          )}
          <div className="composer-row">
            <label className={busy ? 'sticker-trigger off' : 'sticker-trigger'} aria-label={t('Add a picture')} title={t('Add a picture')}>
              <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { void choosePhoto(e.target.files?.[0]); e.target.value = '' }} />
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="8.5" cy="10" r="1.6"/><path d="m4 17 5-4.5 3.5 3 3-2.5L21 17"/></svg>
            </label>
            <button type="button" className="sticker-trigger" aria-haspopup="dialog" aria-label={t('Stickers')} disabled={busy} onClick={()=>setPicker(true)}>
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M21 14l-7 7H8q-5 0-5-5V8q0-5 5-5h8q5 0 5 5zm0 0h-3q-4 0-4 4v3M8 9v1m7-1v1m-7 3q2 3 5 1"/></svg>
            </button>
            <textarea ref={box} rows={1} maxLength={2000} value={text} placeholder={t('Write a message…')} aria-label={t('Write a message…')}
              onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setPick(0); hush(false) }}
              onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
              onKeyDown={(e) => {
                if (offered.length) {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick((pick + (e.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length); return }
                  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); mention(offered[pick] ?? offered[0]); return }
                  if (e.key === 'Escape') { e.preventDefault(); hush(true); return }
                }
                if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send() }
              }} />
            <button className="primary send" disabled={busy || (!text.trim() && !photo)} aria-label={t('Send')} title={t('Send')}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>
            </button>
          </div>
        </form>
        {picker && <StickerPicker key={me} busy={busy} send={send} close={()=>setPicker(false)}/>}
      </div>
    </>
  )
}
