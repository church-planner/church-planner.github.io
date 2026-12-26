import {useState,useRef,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {supabase} from '../cloud'
import {t,lang} from '../i18n'
import {findGifs,gifUrl,type Gif,type GifKind} from '../logic/gifs'
import {type Sticker} from '../logic/stickers'
import './stickers.css'

/** A photo sent in chat, or a sticker made in an earlier version of the app. Fetched only when it scrolls into view. */
export function StickerArt({id}:{id:string}){
  const host=useRef<HTMLDivElement>(null)
  const big=useRef<HTMLDialogElement>(null)
  const [media,set]=useState<Sticker>()
  const [error,fail]=useState(false)
  const [retry,refresh]=useState(0)
  useEffect(()=>{
    let active=true
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return
      observer.disconnect()
      void supabase.rpc('read_chat_sticker',{msg_id:id}).then(({data})=>{
        if(!active)return
        if(data)set(data)
        else fail(true)
      })
    },{rootMargin:'180px'})
    observer.observe(host.current!)
    return ()=>{active=false;observer.disconnect()}
  },[id,retry])
  // A plain still picture is a photo someone sent: shown in its own shape, and a tap opens it large.
  if(media&&media.effect==='still'&&!media.caption) return <div className="photo-host" ref={host}>
    <button type="button" className="photo-open" aria-label={t('Open picture')} onClick={()=>big.current?.showModal()}><img src={media.image} alt={t('Picture')}/></button>
    <dialog ref={big} className="photo-big no-swipe" onClick={()=>big.current?.close()}><img src={media.image} alt={t('Picture')}/></dialog>
  </div>
  return <div className="stamp-host" ref={host}>
    {media?<span className={'stamp '+media.effect} role="img" aria-label={media.caption||t('Sticker')}>
      <img src={media.image} alt="" style={media.effect==='clip'?{animationDuration:media.ms+'ms'}:undefined}/>
      {media.caption&&<strong>{media.caption}</strong>}
    </span>:error?<button onClick={()=>{fail(false);refresh(retry+1)}}>{t('Retry')}</button>:<span className="photo-wait" role="status" aria-label={t('Loading')}/>}
  </div>
}

/** A sticker or GIF from GIPHY, always shown from GIPHY's own servers. */
export function GifArt({id,title=''}:{id:string;title?:string}){
  const [broken,setBroken]=useState(false)
  return <span className="gif-art">
    {broken?'[GIF]':<img alt={title||'GIF'} loading="lazy" decoding="async" referrerPolicy="no-referrer" src={gifUrl(id)} onError={()=>setBroken(true)}/>}
    <small>GIPHY</small>
  </span>
}

/** Live search of GIPHY's stickers and GIFs, family-safe results only. Nobody leaves the app. */
export function StickerPicker({send,busy,close}:{send:(g:Gif)=>Promise<boolean>;busy:boolean;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [kind,setKind]=useState<GifKind>('stickers')
  const [query,search]=useState('')
  const [list,setList]=useState<Gif[]>()
  const [failed,fail]=useState('')
  const [choice,choose]=useState<Gif>()
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    let active=true
    // Wait for a pause in typing: the choir shares a small number of searches an hour.
    const timer=setTimeout(()=>{
      findGifs(kind,query,lang).then(found=>{if(active){setList(found);fail('')}},
        e=>{if(active)fail(e.message==='busy'?t('The choir has used all its GIF searches for this hour. Try again later.'):t('Could not search. Check your connection and try again.'))})
    },query?500:0)
    return ()=>{active=false;clearTimeout(timer)}
  },[kind,query])
  return createPortal(<dialog ref={dialog} className="studio no-swipe" aria-labelledby="studio-name"
    onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header><h2 id="studio-name">{t('Stickers')}</h2>
      <button disabled={busy} aria-label={t('Close')} onClick={close}>✕</button></header>
    {choice?<div className="cats-pane cats-preview">
      <GifArt id={choice.gif} title={choice.title}/>
      {failed&&<p role="alert">{failed}</p>}
      <div className="cats-bar">
        <button disabled={busy} onClick={()=>{choose(undefined);fail('')}}>{t('Back')}</button>
        <button className="primary" disabled={busy} onClick={async()=>{if(await send(choice))close();else fail(t('Could not send. Check your connection and try again.'))}}>{t('Send')}</button>
      </div>
    </div>:<div className="cats-pane">
      <div className="cats-bar cats-filters">{(['stickers','gifs'] as const).map(k=>
        <button key={k} aria-pressed={k===kind} onClick={()=>{setKind(k);setList(undefined)}}>{k==='gifs'?'GIFs':t('Stickers')}</button>)}</div>
      <input type="search" autoFocus aria-label={t('Search GIPHY')} placeholder={t('Search GIPHY')} value={query} maxLength={50} onChange={e=>{search(e.target.value);setList(undefined)}}/>
      {failed?<p role="alert">{failed}</p>:!list?<p role="status">•••</p>:!list.length&&<p>{t('No stickers found')}</p>}
      {!failed&&list&&<div className="cats-grid">{list.map(g=><button key={g.gif} aria-label={g.title||'GIF'} onClick={()=>choose(g)}>
        <img alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" src={g.thumb}/></button>)}</div>}
      <small className="gif-mark">Powered by GIPHY</small>
    </div>}
  </dialog>,document.body)
}
