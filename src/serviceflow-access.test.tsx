import {vi,test,expect} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import ServiceFlowDownload from './pages/ServiceFlowDownload'
const state=vi.hoisted(()=>({status:'member',role:'staff'}))
vi.mock('react',async original=>({...await original<typeof import('react')>(),useSyncExternalStore:()=>state}))
vi.mock('./cloud',()=>({supabase:{auth:{onAuthStateChange:()=>{}},storage:{from:()=>({})}},arrivedByInvite:false,emailLink:false}))
vi.mock('./i18n',()=>({lang:'en'}))
vi.mock('./spotify',()=>({}))
vi.mock('./store',()=>({}))
test.each([['member','admin',true],['member','staff',false],['signedOut','',false],['pending','',false],['mfa','',false]])('%s %s', (status,role,allowed)=>{
 Object.assign(state,{status,role})
 const html=renderToStaticMarkup(<ServiceFlowDownload/>)
 if(allowed)expect(html).toContain('Download ServiceFlow for Windows')
 else expect(html).toBe('')
})

