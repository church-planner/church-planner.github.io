import { choirAccess } from '../logic/choirAccess'
import { GifArt, PresetArt, StickerArt, StickerPicker, type Pick } from './Stickers'
import { presetFor } from '../logic/presets'
import { gifBody, gifFor } from '../logic/gifs'
import { useEffect, useRef, useState } from 'react'
import { useAuth, useIsAdmin } from '../auth'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { dayOf, latestFromOthers, linkify, shortLink, threads } from '../logic/chat'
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
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(60)
  const [open, setOpen] = useState<string[]>([])
  const box = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)

  const all = threads(db.messages ?? [])
  const list = all.slice(-shown)
  const room = db.people.filter((p) => choirAccess(db.groups,p) && p.photo).concat(db.people.filter((p) => choirAccess(db.groups,p) && !p.photo))
  const newest = latestFromOthers(db.messages ?? [], me)
  useEffect(() => {
    if (newest) localStorage.setItem(SEEN_KEY, newest)
  }, [newest])
  // Open on the latest messages, like any chat.
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [])
  // The message being answered was removed: stop replying to it.
  useEffect(() => {
    if (replyTo && !(db.messages ?? []).some((m) => m.id === replyTo.id)) setReplyTo(null)
  }, [db.messages, replyTo])

  async function send(sticker?: Pick) {
    // A built-in sticker or a GIPHY item travels as a short text; a made one as a picture kept beside the message.
    const made = sticker && 'image' in sticker ? sticker : undefined
    const body = sticker && 'body' in sticker ? sticker.body : sticker && 'gif' in sticker ? gifBody(sticker.gif) : made ? '[Sticker]' : text.trim()
    if (!body || busy) return false
    setBusy(true)
    const { error } = made
      ? await supabase.rpc('post_chat_sticker', { msg_id: uid(), media: made, reply_to: replyTo?.id ?? null })
      : await supabase.rpc('post_message', { msg_id: uid(), body, reply_to: replyTo?.id ?? null })
    setBusy(false)
    if (error) {
      toast(error.message.includes('Too many') ? t('You are sending messages too quickly. Wait a moment.') : t('Could not send. Check your connection and try again.'))
      return false
    }
    const wasReply = !!replyTo
    if (!sticker) setText('')
    setReplyTo(null)
    await syncNow()
    if (!wasReply) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
    return true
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
    const preset = sticker ? undefined : presetFor(m.text)
    const gif = sticker || preset ? undefined : gifFor(m.text)
    const parts = linkify(m.text)
    const playable = parts.map((p) => embedFor(p.url)).filter((e) => e !== null)
    const folded = isLong(m.text) && !open.includes(m.id)
    return (
    <div className={m.uid === me ? 'msg mine' : 'msg'} key={m.id}>
      {m.uid !== me && <Avatar name={m.by} photo={photoOf(m.by)} />}
      <div className="msg-body">
        <div className="msg-head">
          <strong>{m.uid === me ? t('You') : m.by}</strong>
          <time dateTime={m.at}>{when(m.at)}</time>
        </div>
        {sticker ? <StickerArt id={m.id}/> : preset ? <PresetArt item={preset}/> : gif ? <GifArt id={gif}/> : <div className="bubble">
          <p className={folded ? 'folded' : undefined}>{parts.map((p, i) => p.url
            ? <a key={i} href={p.url} title={p.url} target="_blank" rel="noopener noreferrer nofollow">{shortLink(p.url)}</a>
            : <span key={i}>{p.text}</span>)}</p>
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
        </div>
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
            <section className="thread" key={root.id}>
              {(i === 0 || dayOf(list[i - 1].root.at) !== dayOf(root.at)) && <div className="day-line"><span>{dayLabel(dayOf(root.at))}</span></div>}
              {bubble(root, root)}
              {replies.length > 0 && <div className="replies">{replies.map((r) => bubble(r, root))}</div>}
            </section>
          ))}
        </div>
        <div ref={end} />
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send() }}>
          {replyTo && (
            <div className="replying">
              <span>{t('Replying to {name}', { name: replyTo.by })}</span>
              <button type="button" className="ghost sm" onClick={() => setReplyTo(null)}>{t('Cancel')}</button>
            </div>
          )}
          <div className="composer-row">
            <button type="button" className="sticker-trigger" aria-haspopup="dialog" aria-label={t('Stickers')} disabled={busy} onClick={()=>setPicker(true)}>
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M21 14l-7 7H8q-5 0-5-5V8q0-5 5-5h8q5 0 5 5zm0 0h-3q-4 0-4 4v3M8 9v1m7-1v1m-7 3q2 3 5 1"/></svg>
            </button>
            <textarea ref={box} rows={1} maxLength={2000} value={text} placeholder={t('Write a message…')} aria-label={t('Write a message…')}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send() }
              }} />
            <button className="primary send" disabled={busy || !text.trim()} aria-label={t('Send')} title={t('Send')}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>
            </button>
          </div>
        </form>
        {picker && <StickerPicker key={me} user={me} busy={busy} send={send} close={()=>setPicker(false)}/>}
      </div>
    </>
  )
}
