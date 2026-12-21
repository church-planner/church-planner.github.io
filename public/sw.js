// Present only so browsers offer "Install app". It deliberately caches nothing:
// the app always loads the newest version from the network.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {})

// Notifications: show what the server sends, and open the app on the right page when tapped.
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (e) { /* not JSON: show a plain notice */ }
  const title = typeof data.title === 'string' ? data.title : 'Church Planner'
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body : '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    data: { url: typeof data.url === 'string' ? data.url : './' },
  }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // Only ever open a page of this app.
  let target = self.registration.scope
  try {
    const wanted = new URL(event.notification.data && event.notification.data.url, self.registration.scope)
    if (wanted.href.startsWith(self.registration.scope)) target = wanted.href
  } catch (e) { /* keep the app's start page */ }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope))
    if (open) {
      open.postMessage({ type: 'open', url: target })
      return open.focus()
    }
    return self.clients.openWindow(target)
  }))
})
