import { supabase } from './cloud'

/** Phone and browser notifications for this device. */
export type PushState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on'

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const capable = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function registration() {
  // The service worker is only registered on the published site.
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? navigator.serviceWorker.ready : null
}

export async function pushState(): Promise<PushState> {
  // iPhones only allow notifications for an app added to the Home Screen.
  if (isIOS && !installed) return 'needs-install'
  if (!capable) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await registration()
  if (!reg) return 'unsupported'
  return Notification.permission === 'granted' && (await reg.pushManager.getSubscription()) ? 'on' : 'off'
}

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function save(sub: PushSubscription) {
  const j = sub.toJSON()
  const { error } = await supabase.functions.invoke('push', { body: { action: 'subscribe', endpoint: sub.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth } })
  return !error
}

/** Asks permission (must follow a tap) and registers this device. */
export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return Notification.permission === 'denied' ? 'blocked' : 'off'
  const reg = await registration()
  if (!reg) return 'unsupported'
  const { data, error } = await supabase.functions.invoke('push', { body: { action: 'key' } })
  if (error || typeof (data as { key?: string }).key !== 'string') return 'off'
  const key = bytes((data as { key: string }).key)
  let sub = await reg.pushManager.getSubscription()
  // A subscription made with an older key cannot be used: replace it.
  if (sub && sub.options.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))) !== btoa(String.fromCharCode(...key))) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  return (await save(sub)) ? 'on' : 'off'
}

export async function disablePush() {
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await supabase.functions.invoke('push', { body: { action: 'unsubscribe', endpoint: sub.endpoint } })
  await sub.unsubscribe()
}

/** On sign-in: tie an existing subscription on this device to whoever is signed in now. */
export async function refreshPush() {
  if (!capable || Notification.permission !== 'granted') return
  const sub = await (await registration())?.pushManager.getSubscription()
  if (sub) await save(sub)
}

export const testPush = async () => {
  const { data, error } = await supabase.functions.invoke('push', { body: { action: 'test' } })
  return !error && (data as { status?: string }).status === 'sent'
}
