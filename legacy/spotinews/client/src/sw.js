import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching'

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST || [])

self.addEventListener('push', event => {
  let data = {}
  try { data = event.data?.json() ?? {} } catch { data = { title: 'SpotiNews', body: '' } }

  event.waitUntil(
    self.registration.showNotification(data.title || 'SpotiNews', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.spotifyUri || 'spotinews',
      renotify: true,
      data: {
        spotifyUri: data.spotifyUri,
        spotifyUrl: data.spotifyUrl,
      },
    })
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const uri = event.notification.data?.spotifyUri
  const url = event.notification.data?.spotifyUrl
  if (!uri && !url) return

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus()
      }
      return clients.openWindow(uri || url)
    })
  )
})
