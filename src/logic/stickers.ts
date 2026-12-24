export type Sticker = {
  image:string
  caption:string
  effect:'clip'|'still'|'bounce'|'tilt'|'pulse'
  ms:number
}
export const frames=20
export function crop(width:number,height:number,zoom:number,x:number,y:number){
  const size=Math.min(width,height)/zoom
  return [(width-size)*x/100,(height-size)*y/100,size,size] as const
}
export function clipRange(duration:number,start:number,length:number){
  const seconds=Math.min(3,duration,length)
  return {start:Math.max(0,Math.min(duration-seconds,start)),seconds}
}
function seek(video:HTMLVideoElement,time:number){
  if(!video.seeking && Math.abs(video.currentTime-time)<0.001 && video.readyState>=2) return Promise.resolve()
  return new Promise<void>((resolve,reject)=>{
    function done(){
      clearTimeout(timer)
      video.removeEventListener('seeked',done)
      if(video.seeking || video.readyState<2) reject(new Error('Video unavailable'))
      else resolve()
    }
    const timer=setTimeout(done,5000)
    video.addEventListener('seeked',done)
    video.currentTime=time
  })
}

// Draw only selected pixels. No audio track or camera metadata leaves the device.
export async function renderSticker(source:HTMLImageElement|HTMLVideoElement,
  zoom:number,x:number,y:number,start:number,length:number){
  const video=source instanceof HTMLVideoElement ? source : null
  const side=video?180:384
  const canvas=document.createElement('canvas')
  canvas.width=side*(video?frames:1)
  canvas.height=side
  const ctx=canvas.getContext('2d')!
  const area=source instanceof HTMLVideoElement
    ?crop(source.videoWidth,source.videoHeight,zoom,x,y)
    :crop(source.naturalWidth,source.naturalHeight,zoom,x,y)
  for(let i=0;i<(video?frames:1);i++){
    if(video) await seek(video,start+i*length/frames)
    ctx.drawImage(source,...area,i*side,0,side,side)
  }
  for(const quality of [.83,.65,.45]){
    const result=canvas.toDataURL(video?'image/jpeg':'image/webp',quality)
    if(result.startsWith('data:image/')&&result.length<495000) return result
  }
  throw new Error('Size')
}
