// Present only so browsers offer "Install app". It deliberately caches nothing:
// the app always loads the newest version from the network.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {})
