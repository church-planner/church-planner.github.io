import {useState,useRef,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {supabase} from '../cloud'
import {t,lang} from '../i18n'
import {findGifs,gifUrl,type Gif,type GifKind} from '../logic/gifs'
import {clipRange,renderSticker,type Sticker} from '../logic/stickers'
import {effects,personalize,popular,matches,remember,savedPresets,presets,type Preset} from '../logic/presets'
import './stickers.css'

/** Anything the picker can send: a built-in sticker or a GIPHY item (sent as a short text), or a made sticker (sent as a picture). */
export type Pick=Sticker|Preset|Gif
type PaneProps={send:(s:Pick)=>Promise<boolean>;busy:boolean;close:()=>void}

const sendFailed=()=>t('Could not send. Check your connection and try again.')

/** A built-in sticker: a cell of the meme sheets or one of Google's animated emoji. */
export function PresetArt({item,thumb=false}:{item:Preset;thumb?:boolean}){
  const [broken,setBroken]=useState(false)
  if(item.effect) return <span className="cat-stamp" role="img" aria-label={item.label}>
    <span className={'cat-art '+item.effect}><PresetArt item={{...presets[item.cell],label:''}} thumb={thumb}/></span>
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
      backgroundImage:cell>16?'url(./animals.webp)':'url(./cats.webp)',
      backgroundPosition:(idx%4)*100/3+'% '+Math.floor(idx/4)*100/3+'%'
    }}/>
    <span className="cat-caption">{label}</span>
  </span>
}

function Art({item}:{item:Sticker}){
  return <span className={'stamp '+item.effect} role="img" aria-label={item.caption||t('Sticker')}>
    <img src={item.image} alt="" style={item.effect==='clip'?{animationDuration:item.ms+'ms'}:undefined}/>
    {item.caption&&<strong>{item.caption}</strong>}
  </span>
}

/** Fetches a made sticker's picture once its place comes near the screen. */
function useMedia(id:string){
  const host=useRef<HTMLDivElement>(null)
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
  return {host,media,error,again:()=>{fail(false);refresh(retry+1)}}
}

export function StickerArt({id}:{id:string}){
  const {host,media,error,again}=useMedia(id)
  return <div className="stamp-host" ref={host}>
    {media?<Art item={media}/>:error?<button onClick={again}>{t('Retry')}</button>:'[Sticker]'}
  </div>
}

/** The built-in set: search, groups, favourites, recently sent, and a caption on any meme. */
function PresetPane({user,send,busy,close}:PaneProps&{user:string}){
  const key='cp-cats-'+user
  const [favorites,setFavorites]=useState(()=>savedPresets(key+'-stars'))
  const [recent]=useState(()=>savedPresets(key+'-recent'))
  const [tab,setTab]=useState(0)
  const [choice,choose]=useState<Preset>()
  const [editing,edit]=useState(false)
  const [caption,setCaption]=useState('')
  const [effect,setEffect]=useState('dance')
  const current=choice&&editing&&caption.trim()?personalize(choice,caption,effect):choice
  const starred=(s:Preset)=>favorites.some(x=>x.body===s.body)
  const [failed,setFailed]=useState(false)
  const [query,search]=useState('')
  const [group,filter]=useState('')
  const [count,limit]=useState(24)
  const groups:Record<string,string>={'Memes':t('Memes'),'Smileys and emotions':t('Smileys and emotions'),People:t('People'),'Animals and nature':t('Animals and nature'),'Food and drink':t('Food and drink'),'Travel and places':t('Travel and places'),'Activities and events':t('Activities and events'),Objects:t('Objects'),Symbols:t('Symbols'),Flags:t('Flags')}
  const list=[query||group?presets:popular,favorites,recent][tab].filter(s=>(!group||group==='*'||s.group===group)&&matches(s,query))
  function star(s:Preset){
    const next=starred(s)?favorites.filter(x=>x.body!==s.body):[s,...favorites]
    setFavorites(next)
    remember(key+'-stars',next)
  }
  async function post(s:Preset){
    if(await send(s)){
      remember(key+'-recent',[s,...recent.filter(x=>x.body!==s.body)].slice(0,8))
      close()
    }else setFailed(true)
  }
  if(current) return <div className="cats-pane cats-preview">
    <PresetArt item={current}/>
    {editing?<div className="cats-bar maker">
      <input autoFocus value={caption} maxLength={30} aria-label={t('Your caption')} placeholder={t('Your caption')} onChange={e=>setCaption(e.target.value)}/>
      <select aria-label={t('Animation')} value={effect} onChange={e=>setEffect(e.target.value)}>
        {effects.map((v,i)=><option value={v} key={v}>{[t('Dance'),t('Shake'),t('Pulse'),t('Laugh')][i]}</option>)}
      </select>
    </div>:!current.code&&<button onClick={()=>{edit(true);setCaption(current.effect?current.label:'');setEffect(current.effect||'dance')}}>{t('Add my own caption')}</button>}
    {failed&&<p role="alert">{sendFailed()}</p>}
    <div className="cats-bar">
      <button disabled={busy} onClick={()=>{if(editing)edit(false);else choose(undefined);setFailed(false)}}>{t('Back')}</button>
      <button disabled={busy||(editing&&!caption.trim())} aria-label={t('Favorites')} aria-pressed={starred(current)} onClick={()=>star(current)}>{starred(current)?'★':'☆'}</button>
      <button className="primary" disabled={busy||(editing&&!caption.trim())} onClick={()=>void post(current)}>{t('Send')}</button>
    </div>
  </div>
  return <div className="cats-pane">
    <div className="cats-bar cats-filters">{[t('Popular'),t('Favorites'),t('Recent')].map((name,i)=>
      <button key={i} aria-pressed={i===tab} onClick={()=>{setTab(i);filter('');search('');limit(24)}}>{name}</button>)}</div>
    <div className="cats-bar">
      <input type="search" aria-label={t('Search')} placeholder={t('Search')} value={query} onChange={e=>{search(e.target.value);limit(24)}}/>
      <select aria-label={t('Stickers')} value={group} onChange={e=>{filter(e.target.value);limit(24)}}>
        {tab===0&&<option value="">{query?t('All'):t('Popular')}</option>}
        {(!query||tab!==0||group==='*')&&<option value="*">{t('All')}</option>}
        {Object.entries(groups).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    {!list.length&&<p>{query||group||!tab?t('No stickers found'):tab===1?t('Select a sticker and tap the star to save it.'):t('Your recently sent stickers will appear here.')}</p>}
    <div className="cats-grid">{list.slice(0,count).map(s=><button key={s.body} aria-label={s.label} onClick={()=>choose(s)}><PresetArt item={s} thumb/></button>)}
      {count<list.length&&<button className="cats-more" onClick={()=>limit(count+24)}>{t('Show more')}</button>}
    </div>
    <small><a href="https://googlefonts.github.io/noto-emoji-animation/" target="_blank" rel="noreferrer">Google Animated Noto Emoji</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></small>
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

/** Live search of GIPHY's stickers and GIFs, family-safe results only. */
function GifPane({send,busy,close}:PaneProps){
  const [kind,setKind]=useState<GifKind>('stickers')
  const [query,search]=useState('')
  const [list,setList]=useState<Gif[]>()
  const [failed,fail]=useState('')
  const [choice,choose]=useState<Gif>()
  useEffect(()=>{
    let active=true
    // Wait for a pause in typing: the choir shares a small number of searches an hour.
    const timer=setTimeout(()=>{
      findGifs(kind,query,lang).then(found=>{if(active){setList(found);fail('')}},
        e=>{if(active)fail(e.message==='busy'?t('The choir has used all its GIF searches for this hour. Try again later.'):t('Could not search. Check your connection and try again.'))})
    },query?500:0)
    return ()=>{active=false;clearTimeout(timer)}
  },[kind,query])
  if(choice) return <div className="cats-pane cats-preview">
    <GifArt id={choice.gif} title={choice.title}/>
    {failed&&<p role="alert">{failed}</p>}
    <div className="cats-bar">
      <button disabled={busy} onClick={()=>{choose(undefined);fail('')}}>{t('Back')}</button>
      <button className="primary" disabled={busy} onClick={async()=>{if(await send(choice))close();else fail(sendFailed())}}>{t('Send')}</button>
    </div>
  </div>
  return <div className="cats-pane">
    <div className="cats-bar cats-filters">{(['stickers','gifs'] as const).map(k=>
      <button key={k} aria-pressed={k===kind} onClick={()=>{setKind(k);setList(undefined)}}>{k==='gifs'?'GIFs':t('Stickers')}</button>)}</div>
    <input type="search" aria-label={t('Search GIPHY')} placeholder={t('Search GIPHY')} value={query} maxLength={50} onChange={e=>{search(e.target.value);setList(undefined)}}/>
    {failed?<p role="alert">{failed}</p>:!list?<p role="status">•••</p>:!list.length&&<p>{t('No stickers found')}</p>}
    {!failed&&list&&<div className="cats-grid">{list.map(g=><button key={g.gif} aria-label={g.title||'GIF'} onClick={()=>choose(g)}>
      <img alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" src={g.thumb}/></button>)}</div>}
    <small className="gif-mark">Powered by GIPHY</small>
  </div>
}

function ShelfTile({id,pick}:{id:string;pick:(s:Sticker)=>void}){
  const {host,media,error,again}=useMedia(id)
  return <div className="shelf-tile" ref={host}>
    {media?<button aria-label={media.caption||t('Sticker')} onClick={()=>pick(media)}><Art item={media}/></button>
      :error?<button onClick={again}>{t('Retry')}</button>:<span aria-hidden="true">•••</span>}
  </div>
}

/** Every different sticker someone in the choir has made and sent, newest first, ready to send again. */
function ShelfPane({send,busy,close}:PaneProps){
  const [ids,setIds]=useState<string[]>()
  const [failed,fail]=useState('')
  const [choice,choose]=useState<Sticker>()
  const [round,again]=useState(0)
  useEffect(()=>{
    let active=true
    void supabase.rpc('chat_sticker_shelf').then(({data,error})=>{
      if(!active)return
      if(error)fail(t('Could not load the choir stickers. Check your connection and try again.'))
      else setIds(data as string[])
    })
    return ()=>{active=false}
  },[round])
  if(choice) return <div className="cats-pane cats-preview">
    <Art item={choice}/>
    {failed&&<p role="alert">{failed}</p>}
    <div className="cats-bar">
      <button disabled={busy} onClick={()=>{choose(undefined);fail('')}}>{t('Back')}</button>
      <button className="primary" disabled={busy} onClick={async()=>{if(await send(choice))close();else fail(sendFailed())}}>{t('Send')}</button>
    </div>
  </div>
  return <div className="cats-pane">
    <p>{t('Stickers the choir has made. Tap one to send it again.')}</p>
    {failed?<><p role="alert">{failed}</p><button onClick={()=>{fail('');again(round+1)}}>{t('Retry')}</button></>
      :!ids?<p role="status">•••</p>
      :!ids.length?<p>{t('Nothing here yet. Make a sticker and it will appear here for everyone.')}</p>
      :<div className="cats-grid">{ids.map(id=><ShelfTile key={id} id={id} pick={choose}/>)}</div>}
  </div>
}

/** Make a sticker from a photo, a short video or an animated picture on this device. */
function StudioPane({send,busy,close,lock}:PaneProps&{lock:(on:boolean)=>void}){
  const video=useRef<HTMLVideoElement>(null)
  const photo=useRef<HTMLImageElement>(null)
  const [source,setSource]=useState('')
  const [film,setFilm]=useState(false)
  const [duration,setDuration]=useState(0)
  const [start,setStart]=useState(0)
  const [length,setLength]=useState(2)
  const [zoom,setZoom]=useState(1)
  const [x,setX]=useState(50)
  const [y,setY]=useState(50)
  const [effect,setEffect]=useState<Sticker['effect']>('bounce')
  const [caption,setCaption]=useState('')
  const [image,setImage]=useState('')
  const [working,setWorking]=useState(false)
  const [error,fail]=useState('')
  const work=(on:boolean)=>{setWorking(on);lock(on)}
  const locked=working||busy
  const range=clipRange(duration,start,length)
  const problem=t('Cannot use this file. Try a smaller photo or a different clip.')
  const item:Sticker={image,caption,effect:film?'clip':effect,ms:film?Math.round(range.seconds*1000):1000}
  useEffect(()=>()=>{if(source) URL.revokeObjectURL(source)},[source])
  async function choose(file:File){
    fail('');setSource('');setImage('');setDuration(0);setStart(0);setZoom(1);setX(50);setY(50)
    setEffect('bounce');setCaption('')
    if(!/^(video\/|image\/(png|gif|jpeg|webp|avif|heic|heif)$)/.test(file.type)||file.size>200_000_000){fail(problem);return}
    const movie=file.type.startsWith('video/')
    setFilm(movie)
    // Preserve animation for exported stickers. Never send a phone video as a file.
    if(file.type==='image/gif'||file.type==='image/webp'){
      work(true)
      try{
        const head=new Uint8Array(await file.slice(0,64).arrayBuffer())
        if(file.type==='image/gif'||new TextDecoder().decode(head).includes('ANIM')){
          if(file.size>370000)throw Error()
          const reader=new FileReader()
          const result=await new Promise<string>((resolve,reject)=>{
            reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file)
          })
          const check=new Image()
          check.src=result
          await check.decode()
          if(check.width>1024||check.height>1024)throw Error()
          setEffect('still');setImage(result);return
        }
      }catch{fail(problem);return}finally{work(false)}
    }
    setSource(URL.createObjectURL(file))
  }
  async function preview(){
    const el=film?video.current:photo.current
    if(!el)return
    work(true);fail('')
    try{setImage(await renderSticker(el,zoom,x,y,range.start,range.seconds))}
    catch{fail(problem)}finally{work(false)}
  }
  const slider=(label:string,value:number,min:number,max:number,step:number,change:(n:number)=>void)=>
    max>min&&<label>{label}<input type="range" min={min} max={max} step={step} value={value} onChange={e=>change(+e.target.value)}/></label>
  return <>
    <fieldset disabled={locked}>
    {!image&&<label className="studio-file">{t('Choose photo or video')}
      <input type="file" accept="image/*,video/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void choose(f)}}/>
    </label>}
    {!image&&!source&&<p>{t('Make a silent loop up to 3 seconds long. Only the finished sticker is shared, and it joins the choir stickers for everyone to reuse.')}</p>}
    {source&&!image&&<>
      <div className="studio-crop" style={{'--zoom':zoom,'--x':x+'%','--y':y+'%'} as React.CSSProperties}>
        {film?<video key={source} ref={video} muted playsInline preload="auto" src={source} onError={()=>fail(problem)}
          onLoadedMetadata={e=>{const d=e.currentTarget.duration;if(Number.isFinite(d)&&d>=.2){setDuration(d);e.currentTarget.currentTime=range.start}else fail(problem)}}/>
          :<img ref={photo} alt="" src={source} onError={()=>fail(problem)} onLoad={()=>setDuration(1)}/>}
      </div>
      {film&&duration>0&&<>
        {slider(t('Clip start')+' '+range.start.toFixed(1)+'s',range.start,0,duration-range.seconds,.1,n=>{setStart(n);if(video.current)video.current.currentTime=n})}
        {slider(t('Duration')+' '+range.seconds.toFixed(1)+'s',range.seconds,.2,Math.min(duration,3),.1,n=>{setLength(n);setStart(Math.min(start,duration-n))})}
      </>}
      {slider(t('Zoom'),zoom,1,3,.05,setZoom)}
      {slider(t('Horizontal'),x,0,100,1,setX)}
      {slider(t('Vertical'),y,0,100,1,setY)}
      <button className="primary" disabled={!duration} onClick={()=>void preview()}>{t('Preview')}</button>
    </>}
    {image&&<>
      <Art item={item}/>
      <input type="text" maxLength={36} placeholder={t('Your caption')} aria-label={t('Your caption')} value={caption} onChange={e=>setCaption(e.target.value)}/>
      {!film&&<select value={effect} aria-label={t('Animation')} onChange={e=>setEffect(e.target.value as Sticker['effect'])}>
        <option value="still">{t('Original')}</option><option value="bounce">{t('Bounce')}</option>
        <option value="tilt">{t('Dance')}</option><option value="pulse">{t('Pulse')}</option>
      </select>}
      <footer><button onClick={()=>{setImage('');fail('')}}>{t('Back')}</button>
        <button className="primary" onClick={async()=>{if(await send(item))close();else fail(sendFailed())}}>{t('Send')}</button></footer>
    </>}
    </fieldset>
    {locked&&<p role="status">•••</p>}
    {error&&<p role="alert">{error}</p>}
  </>
}

/** Everything stays inside the app: the built-in set, the choir's own stickers, GIPHY search, and a maker. */
export function StickerPicker({user,send,busy,close}:PaneProps&{user:string}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [pane,setPane]=useState(0)
  const [working,lock]=useState(false)
  const locked=working||busy
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return createPortal(<dialog ref={dialog} className="studio no-swipe" aria-labelledby="studio-name"
    onCancel={e=>{e.preventDefault();if(!locked)close()}}>
    <header><h2 id="studio-name">{t('Stickers')}</h2>
      <button disabled={locked} aria-label={t('Close')} onClick={close}>✕</button></header>
    <div className="cats-bar studio-tabs">{[t('Library'),t('Choir'),'GIFs',t('Make my own')].map((name,i)=>
      <button key={i} disabled={locked} aria-pressed={i===pane} onClick={()=>setPane(i)}>{name}</button>)}</div>
    {pane===0&&<PresetPane user={user} send={send} busy={busy} close={close}/>}
    {pane===1&&<ShelfPane send={send} busy={busy} close={close}/>}
    {pane===2&&<GifPane send={send} busy={busy} close={close}/>}
    {pane===3&&<StudioPane send={send} busy={busy} close={close} lock={lock}/>}
  </dialog>,document.body)
}
