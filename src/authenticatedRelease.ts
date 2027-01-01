import publicKey from './release-key.json'
import {release as base} from './serviceFlowRelease'
export async function authenticatedRelease(data:Blob){
 if(data.size>65536)throw Error('manifest')
 const {payload,signature}=JSON.parse(await data.text())
 const key=await crypto.subtle.importKey('jwk',publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
 if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Uint8Array.from(atob(signature),c=>c.charCodeAt(0)),new TextEncoder().encode(payload)))throw Error('signature')
 const m:typeof base & {product:string}=JSON.parse(payload)
 if(m.product!=='ServiceFlow-win-x64'||!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(m.version)||m.chunk!==4194304||!Number.isSafeInteger(m.size)||m.size<1||m.size>1500000000||m.parts.length!==Math.ceil(m.size/m.chunk)||![m.hash,...m.parts].every(h=>/^[a-f0-9]{64}$/.test(h)))throw Error('manifest')
 const n=(v:string)=>v.split('.').reduce((a,x)=>a*10000+Number(x),0)
 if(n(m.version)<n(base.version))throw Error('version')
 return m
}
