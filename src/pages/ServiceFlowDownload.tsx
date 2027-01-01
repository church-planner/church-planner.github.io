import {useEffect, useState} from 'react'
import {supabase} from '../cloud'
import {lang} from '../i18n'
import {useIsAdmin} from '../auth'
import {authenticatedRelease} from '../authenticatedRelease'
import {release as base} from '../serviceFlowRelease'


const storage=supabase.storage.from('serviceflow-releases')
const fileName=(i:number)=>String(i).padStart(4,'0')+'.part'
const tr=(en:string,fr:string)=>lang==='fr'?fr:en
async function verify(blob:Blob,i:number,release:typeof base){
 const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
 if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==release.parts[i])
 throw Error('integrity')
}
export default function ServiceFlowDownload(){
 const admin=useIsAdmin()
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[progress,setProgress]=useState(0)
 const [release,setRelease]=useState(base)
 async function check(){
 try{
 const prefix='0'.repeat(64)
 const index=await storage.list(prefix)
 if(index.error)throw Error()
 let release=base
 if(index.data.some(x=>x.name==='0000.part')){
  const object=await storage.download(prefix+'/0000.part')
  if(!object.data)throw Error()
  release=await authenticatedRelease(object.data)
 }
 setRelease(release)
 const {data,error}=await storage.list(release.hash,{limit:500})
 if(error){setMessage(tr('Private storage unavailable. Check your connection and admin access.','Stockage privé indisponible. Vérifiez votre connexion et vos droits.'));return}
 const names=new Set(data.map(v=>v.name))
 const complete=release.parts.every((_,i)=>names.has(fileName(i)))
 setReady(complete)
 setMessage(complete?'':tr('Release incomplete. Please retry later.','Version incomplète. Réessayez plus tard.'))
 }catch{setReady(false);setMessage(tr('Could not verify the private release.','Impossible de vérifier la version privée.'))}
 }
 useEffect(()=>{if(!admin)return;void check();const id=setInterval(()=>{if(!document.hidden)void check()},300000);return ()=>clearInterval(id)},[admin])
 if(!admin)return null
 async function transfer(){
 if(busy)return
 const selected=release
 setBusy(true);setProgress(0)
 const total=selected.parts.length
 const chunks:Blob[]=[]
 try{
 setMessage(tr('Downloading and verifying…','Téléchargement et vérification…'))
 for(let i=0;i<total;i++){
 const key=selected.hash+'/'+fileName(i)
 const {data,error}=await storage.download(key)
 if(error||!data)throw error
 await verify(data,i,release)
 chunks.push(data)
 setProgress(i+1)
 }

 {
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
 <button disabled={busy} onClick={()=>void check()}>{tr('Check for updates','Rechercher des mises à jour')}</button>
 </section>
}
