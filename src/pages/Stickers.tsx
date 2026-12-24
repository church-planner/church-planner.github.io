import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n'
import { effects, personalize, popular, matches, remember, savedStickers, stickers, type Sticker } from '../logic/stickers'
import './stickers.css'

export function StickerArt({item,thumb=false}:{item:Sticker;thumb?:boolean}) {
  const [broken,setBroken]=useState(false)
  if(item.effect) return <span className="cat-stamp" role="img" aria-label={item.label}>
    <span className={'cat-art '+item.effect}><StickerArt item={{...stickers[item.cell],label:''}} thumb={thumb}/></span>
    <span className="cat-caption">{item.label}</span>
  </span>
  if(item.code) return <span role="img" aria-label={item.label} className="cat-stamp noto-art">
    {thumb||broken||window.matchMedia('(prefers-reduced-motion: reduce)').matches ? item.glyph :
      <img alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={()=>setBroken(true)}
        src={'https://fonts.gstatic.com/s/e/notoemoji/latest/'+item.code+'/512.webp'}/>}
  </span>
  const idx=item.cell>16?item.cell-17:item.cell
  const {cell,label}=item
  const motion=['dance','scheme','laugh','nod','shock','shake','nod','scheme','dance','nod','nap','shock','shake','heart','nod','shock','dance','dance','shock','nod','shock','dance','shake','nap','scheme','nod','laugh','dance','shake','shock','nod','scheme','heart'][cell]
  return <span className="cat-stamp" role="img" aria-label={label}>
    <span className={'cat-art '+motion} style={cell===16?{backgroundImage:'url(./mauvais-jo.png)',backgroundSize:'cover',borderRadius:'12%'}:{
      backgroundImage:cell>16?"url(./animals.webp)":"url(./cats.webp)",
      backgroundPosition:(idx%4)*100/3+'% '+Math.floor(idx/4)*100/3+'%'
    }}/>
    <span className="cat-caption">{label}</span>
  </span>
}

export function StickerPicker({user,send,busy,close}:{user:string;send:(s:Sticker)=>Promise<boolean>;busy:boolean;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const key='cp-cats-'+user
  const [favorites,setFavorites]=useState(()=>savedStickers(key+'-stars'))
  const [recent]=useState(()=>savedStickers(key+'-recent'))
  const [tab,setTab]=useState(0)
  const [choice,choose]=useState<Sticker>()
  const [editing,edit]=useState(false)
  const [caption,setCaption]=useState('')
  const [effect,setEffect]=useState('dance')
  const current=choice && editing && caption.trim()?personalize(choice,caption,effect):choice
  const starred=(s:Sticker)=>favorites.some(x=>x.body===s.body)
  const [failed,setFailed]=useState(false)
  const [query,search]=useState('')
  const [group,filter]=useState('')
  const [count,limit]=useState(24)
  const groups:Record<string,string>={'Memes':t('Memes'),'Smileys and emotions':t('Smileys and emotions'),People:t('People'),'Animals and nature':t('Animals and nature'),'Food and drink':t('Food and drink'),'Travel and places':t('Travel and places'),'Activities and events':t('Activities and events'),Objects:t('Objects'),Symbols:t('Symbols'),Flags:t('Flags')}
  const list=[query||group?stickers:popular,favorites,recent][tab].filter(s=>(!group||group==='*'||s.group===group)&&matches(s,query))
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  function star(s:Sticker){
    const next=starred(s)?favorites.filter(x=>x.body!==s.body):[s,...favorites]
    setFavorites(next)
    remember(key+'-stars',next)
  }
  async function post(s:Sticker) {
    if(await send(s)){
      remember(key+'-recent',[s,...recent.filter(x=>x.body!==s.body)].slice(0,8))
      close()
    }else setFailed(true)
  }
  return createPortal(<dialog ref={dialog} className="cats-panel" aria-labelledby="cats-name"
    onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div className="cats-bar">
      <h2 id="cats-name">{t('Stickers')}</h2>
      <button type="button" className="ghost" disabled={busy} aria-label={t('Close')} onClick={close}>✕</button>
    </div>
    {current ? <div className="cats-preview">
      <StickerArt item={current}/>
      {editing ? <div className="cats-bar maker">
        <input autoFocus value={caption} maxLength={30} aria-label={t('Your caption')} placeholder={t('Your caption')} onChange={e=>setCaption(e.target.value)}/>
        <select aria-label={t('Animation')} value={effect} onChange={e=>setEffect(e.target.value)}>
          {effects.map((v,i)=><option value={v} key={v}>{[t('Dance'),t('Shake'),t('Pulse'),t('Laugh')][i]}</option>)}
        </select>
      </div> : <button className="ghost" onClick={()=>{edit(true);setCaption(current.effect?current.label:'');setEffect(current.effect||'dance')}}>{t('Make my own sticker')}</button>}
      {failed&&<p role="alert">{t('Could not send. Check your connection and try again.')}</p>}
      <div className="cats-bar">
        <button disabled={busy} onClick={()=>{if(editing) edit(false);else choose(undefined);setFailed(false)}}>{t('Back')}</button>
        <button disabled={busy||(editing&&!caption.trim())} aria-label={t('Favorites')} aria-pressed={starred(current)} onClick={()=>star(current)}>{starred(current)?'★':'☆'}</button>
        <button className="primary" disabled={busy||(editing&&!caption.trim())} onClick={()=>void post(current)}>{t('Send')}</button>
      </div>
    </div> : <>
      <div className="cats-bar cats-filters">{[t('Popular'),t('Favorites'),t('Recent')].map((name,i)=>
        <button key={i} aria-pressed={i===tab} onClick={()=>{setTab(i);filter('');search('');limit(24)}}>{name}</button>)}</div>
      <div className="cats-bar">
        <input type="search" aria-label={t('Search')} placeholder={t('Search')} value={query} onChange={e=>{search(e.target.value);limit(24)}}/>
        <select aria-label={t('Stickers')} value={group} onChange={e=>{filter(e.target.value);limit(24)}}>
          {tab===0&&<option value="">{query?t('All'):t('Popular')}</option>}
          {(!query||tab!==0||group==="*")&&<option value="*">{t('All')}</option>}
          {Object.entries(groups).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {!list.length&&<p>{query||group||!tab?t('No stickers found'):tab===1?t('Select a sticker and tap the star to save it.'):t('Your recently sent stickers will appear here.')}</p>}
      <div className="cats-grid">{list.slice(0,count).map(s=><button key={s.body} aria-label={s.label} onClick={()=>choose(s)}><StickerArt item={s} thumb/></button>)}
        {count<list.length&&<button className="cats-more" onClick={()=>limit(count+24)}>{t('Show more')}</button>}
      </div>
    </>}
    <small><a href="https://googlefonts.github.io/noto-emoji-animation/" target="_blank" rel="noreferrer">Google Animated Noto Emoji</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></small>
  </dialog>,document.body)
}
