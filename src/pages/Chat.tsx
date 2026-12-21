import { useEffect, useRef, useState } from 'react'
import { useAuth, useIsAdmin } from '../auth'
import { supabase } from '../cloud'
import { locale, t } from '../i18n'
import { latestFromOthers, linkify, threads } from '../logic/chat'
import { syncNow, uid, useDB } from '../store'
import type { Message } from '../types'
import { Avatar, Header, toast } from '../ui'

export const SEEN_KEY = 'cp-chat-seen'

const when = (at: string) => {
  const d = new Date(at)
  const sameDay = d.toDateString() === new Date().toDateString()
  return d.toLocaleString(locale(), sameDay ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** One conversation for the whole choir: everyone signed in can read, post and reply. */
export default function Chat() {
  const db = useDB()
  const auth = useAuth()
  const admin = useIsAdmin()
  const me = auth.status === 'member' ? auth.userId : ''
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(60)
  const box = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)

  const all = threads(db.messages ?? [])
  const list = all.slice(-shown)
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

  async function send() {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    const { error } = await supabase.rpc('post_message', { msg_id: uid(), body, reply_to: replyTo?.id ?? null })
    setBusy(false)
    if (error) {
      toast(error.message.includes('Too many') ? t('You are sending messages too quickly. Wait a moment.') : t('Could not send. Check your connection and try again.'))
      return
    }
    const wasReply = !!replyTo
    setText('')
    setReplyTo(null)
    await syncNow()
    if (!wasReply) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }

  async function removeMessage(m: Message) {
    if (!confirm(t('Delete this message?'))) return
    const { error } = await supabase.rpc('delete_message', { msg_id: m.id })
    if (error) toast(t('Could not delete the message.'))
    else void syncNow()
  }

  const bubble = (m: Message, root: Message) => (
    <div className={m.uid === me ? 'msg mine' : 'msg'} key={m.id}>
      <Avatar name={m.by} />
      <div className="msg-body">
        <div className="msg-head">
          <strong>{m.by}</strong>
          <time dateTime={m.at}>{when(m.at)}</time>
        </div>
        <p>{linkify(m.text).map((p, i) => p.url
          ? <a key={i} href={p.url} target="_blank" rel="noopener noreferrer nofollow">{p.text}</a>
          : <span key={i}>{p.text}</span>)}</p>
        <div className="msg-actions">
          <button className="ghost sm" onClick={() => { setReplyTo(root); box.current?.focus() }}>{t('Reply')}</button>
          {(m.uid === me || admin) && <button className="ghost sm danger" onClick={() => void removeMessage(m)}>{t('Delete')}</button>}
        </div>
      </div>
    </div>
  )

  return (
    <>
      <Header title={t('Chat')} sub={t('Everyone in the choir can read and reply here.')} />
      <div className="card chat">
        {all.length > list.length && (
          <button className="ghost sm" onClick={() => setShown(shown + 60)}>{t('Show earlier messages')}</button>
        )}
        {!all.length && <p className="muted chat-empty">{t('No messages yet. Start the conversation.')}</p>}
        <div className="chat-list" aria-live="polite">
          {list.map(({ root, replies }) => (
            <section className="thread" key={root.id}>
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
            <textarea ref={box} rows={2} maxLength={2000} value={text} placeholder={t('Write a message…')} aria-label={t('Write a message…')}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send() }
              }} />
            <button className="primary" disabled={busy || !text.trim()}>{t('Send')}</button>
          </div>
        </form>
      </div>
    </>
  )
}
