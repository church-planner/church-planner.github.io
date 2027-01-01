import {useEffect, useState} from 'react'
import {supabase} from '../cloud'
import {lang} from '../i18n'
import {useIsAdmin} from '../auth'
import {previous} from '../serviceFlowPrevious'
import {release} from '../serviceFlowRelease'

const latest=release
const storage=supabase.storage.from('serviceflow-releases')
const fileName=(i:number)=>String(i).padStart(4,'0')+'.part'
const tr=(en:string,fr:string)=>lang==='fr'?fr:en
async function verify(blob:Blob,i:number,release:typeof previous){
 const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
 if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==release.parts[i])
 throw Error('integrity')
}
export default function ServiceFlowDownload(){
 const admin=useIsAdmin()
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[progress,setProgress]=useState(0)
 async function check(){
 const {data,error}=await storage.list(release.hash,{limit:500})
 if(error){setMessage(tr('Private storage unavailable. Check your connection and admin access.','Stockage privé indisponible. Vérifiez votre connexion et vos droits.'));return}
 const names=new Set(data.map(v=>v.name))
 const complete=release.parts.every((_,i)=>names.has(fileName(i)))
 setReady(complete)
 setMessage(complete?'':tr('An administrator must upload the verified installer once before downloading.','Un administrateur doit déposer le fichier vérifié avant le premier téléchargement.'))
 }
 useEffect(()=>{if(admin)void check()},[admin])
 if(!admin)return null
 async function transfer(source?:File,release:typeof previous=latest){
 if(busy)return
 setBusy(true);setProgress(0)
 const total=release.parts.length
 const chunks:Blob[]=[]
 try{
 if(source){
 setMessage(tr('Checking this release…','Vérification de la version…'))
 if(source.size!==release.size)throw Error('integrity')
 for(let i=0;i<total;i++)await verify(source.slice(i*release.chunk,(i+1)*release.chunk),i,release)
 }
 setMessage(source?tr('Uploading privately…','Envoi privé…'):tr('Downloading and verifying…','Téléchargement et vérification…'))
 for(let i=0;i<total;i++){
 const key=release.hash+'/'+fileName(i)
 if(source){
 const bytes=await source.slice(i*release.chunk,(i+1)*release.chunk).arrayBuffer()
 const {error}=await storage.upload(key,bytes,{upsert:true,contentType:'application/octet-stream',cacheControl:'0'})
 if(error)throw error
 }else{
 const {data,error}=await storage.download(key)
 if(error||!data)throw error
 await verify(data,i,release)
 chunks.push(data)
 }
 setProgress(i+1)
 }
 if(source){await check();setMessage(tr('Upload completed.','Envoi terminé.'))}
 else{
 const blob=new Blob(chunks,{type:'application/octet-stream'})
 if(blob.size!==release.size)throw Error('integrity')
 const link=document.createElement('a')
 link.href=URL.createObjectURL(blob);link.download='ServiceFlow-Setup.exe'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),60000)
 setMessage(tr('Verified. Check your Downloads folder.','Vérifié. Consultez vos téléchargements.'))
 }
 }catch(e){
 setMessage(e instanceof Error&&e.message==='integrity'?tr('File does not match this release. Transfer stopped.','Fichier différent de la version attendue. Transfert interrompu.'):tr('Transfer interrupted. Check admin access, available storage and connection, then retry.','Transfert interrompu. Vérifiez vos droits, le stockage et la connexion.'))
 }finally{setBusy(false)}
 }
 return <section className="card stack" aria-label="ServiceFlow">
 <h2>ServiceFlow {release.version}</h2>
 <p className="muted small">Windows x64 · {Math.ceil(release.size/1e6)} MB · {tr('Administrators only','Administrateurs uniquement')}</p>
 <p>{tr('Install the media desk, stage timer and projector on a trusted church computer. The Windows installer is unsigned. Follow your church’s security policy.','Installez la régie, le chronomètre et le projecteur sur un ordinateur de confiance. Le fichier Windows est non signé. Respectez les règles de sécurité de votre église.')}</p>
 <button className="primary" disabled={busy||!ready} onClick={()=>void transfer()}>{tr('Download ServiceFlow for Windows','Télécharger ServiceFlow pour Windows')}</button>
 {busy&&<progress style={{width:'100%'}} value={progress} max={release.parts.length}/>}
 <small role="status">{message}</small>
 {!ready && !busy && <button onClick={()=>void transfer(undefined,previous)}>{tr('Download previous version','Télécharger la version précédente')} · {previous.version}</button>}
 <details open={!ready}><summary>{tr('Verified installer upload','Déposer le fichier vérifié')}</summary>
 <p className="muted small" style={{overflowWrap:'anywhere'}}>SHA-256 · {release.hash}</p>
 <input type="file" disabled={busy} accept=".exe" aria-label={tr('Select installer','Choisir le fichier')} onChange={e=>{
 const f=e.target.files?.[0];e.target.value=''
 if(f&&confirm(tr('Upload this verified release to private administrator storage?','Envoyer cette version au stockage privé des administrateurs ?')))void transfer(f)
 }}/>
 <button disabled={busy} onClick={()=>void check()}>{tr('Check availability','Vérifier la disponibilité')}</button>
 </details>
 </section>
}
