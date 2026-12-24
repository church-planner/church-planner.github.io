import {useState,useRef,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {supabase} from '../cloud'
import {t} from '../i18n'
import {clipRange,renderSticker,type Sticker} from '../logic/stickers'
import './stickers.css'

function Art({item}:{item:Sticker}){
  return <span className={'stamp '+item.effect} role="img" aria-label={item.caption||t('Sticker')}>
    <img src={item.image} alt="" style={item.effect==='clip'?{animationDuration:item.ms+'ms'}:undefined}/>
    {item.caption&&<strong>{item.caption}</strong>}
  </span>
}

export function StickerArt({id}:{id:string}){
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
  return <div className="stamp-host" ref={host}>
    {media?<Art item={media}/>:error?<button onClick={()=>{fail(false);refresh(retry+1)}}>{t('Retry')}</button>:'[Sticker]'}
  </div>
}

const packs=[
  ['Instagram Trending Meme GIFs','tJA80nusb5zi8FCN2LBo-instagram-trending-meme-gifs'],
  ['Dance Party','25co52tzpL760LIHFf2K-dance-party'],
  ['Move! Doodle Dance','7a6qUoQSTCzu2h9zL6Ki'],
  ['LnD Kitty Dance','K5uVrBJG2U3SWmkr1nfq']
]
export function StickerPicker({send,busy,close}:{send:(s:Sticker)=>Promise<boolean>;busy:boolean;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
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
  const [working,work]=useState(false)
  const [error,fail]=useState('')
  const locked=working||busy
  const range=clipRange(duration,start,length)
  const problem=t('Cannot use this file. Try a smaller photo or a different clip.')
  const item:Sticker={image,caption,effect:film?'clip':effect,ms:film?Math.round(range.seconds*1000):1000}
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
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
  return createPortal(<dialog ref={dialog} className="studio no-swipe" aria-labelledby="studio-name"
    onCancel={e=>{e.preventDefault();if(!locked)close()}}>
    <header><h2 id="studio-name">{t('Make my own sticker')}</h2>
      <button disabled={locked} aria-label={t('Close')} onClick={close}>✕</button></header>
    <fieldset disabled={locked}>
    {!image&&<label className="studio-file">{t('Choose photo or video')}
      <input type="file" accept="image/*,video/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void choose(f)}}/>
    </label>}
    {!image&&!source&&<>
      <p>{t('Make a silent loop up to 3 seconds long. Only the finished sticker is shared.')}</p>
      <h3>Sigstick ↗</h3>
      <p>{t('Browse packs and choose a GIF or animated WebP you have permission to share. Imported files are shared as-is, up to 370 KB.')}</p>
      {packs.map(([title,id])=><a key={id} href={'https://www.sigstick.com/pack/'+id} target="_blank" rel="noreferrer">{title} ↗</a>)}
    </>}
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
        <button className="primary" onClick={async()=>{if(await send(item))close();else fail(t('Could not send. Check your connection and try again.'))}}>{t('Send')}</button></footer>
    </>}
    </fieldset>
    {locked&&<p role="status">•••</p>}
    {error&&<p role="alert">{error}</p>}
  </dialog>,document.body)
}
