beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  try { require('../src/db')._closeDb() } catch (_) {}
  delete process.env.DB_PATH
})

function getNotificationsMocks() {
  // Patch web-push module object directly (notifications.js uses webpush.xxx() not destructured)
  const webpush = require('web-push')
  webpush.generateVAPIDKeys = vi.fn(() => ({ publicKey: 'pub_key', privateKey: 'priv_key' }))
  webpush.setVapidDetails = vi.fn()
  webpush.sendNotification = vi.fn().mockResolvedValue({ statusCode: 201 })
  return webpush
}

describe('initVapid', () => {
  it('generates and stores VAPID keys on first call', () => {
    const webpush = getNotificationsMocks()
    const db = require('../src/db')
    const { initVapid } = require('../src/notifications')
    const pubKey = initVapid()
    expect(pubKey).toBe('pub_key')
    expect(db.getSetting('vapid_public_key')).toBe('pub_key')
    expect(db.getSetting('vapid_private_key')).toBe('priv_key')
  })

  it('reuses existing VAPID keys on subsequent calls', () => {
    const webpush = getNotificationsMocks()
    const db = require('../src/db')
    const { initVapid } = require('../src/notifications')
    db.setSetting('vapid_public_key', 'existing_pub')
    db.setSetting('vapid_private_key', 'existing_priv')
    const pubKey = initVapid()
    expect(pubKey).toBe('existing_pub')
    expect(webpush.generateVAPIDKeys).not.toHaveBeenCalled()
  })
})

describe('sendWebPush', () => {
  it('sends notification to all subscriptions', async () => {
    const webpush = getNotificationsMocks()
    const db = require('../src/db')
    const { sendWebPush } = require('../src/notifications')
    db.savePushSubscription({ endpoint: 'https://push.test/1', p256dh: 'key1', auth: 'auth1' })
    db.savePushSubscription({ endpoint: 'https://push.test/2', p256dh: 'key2', auth: 'auth2' })

    await sendWebPush({ artist_name: 'Artist', title: 'Album', type: 'album', release_date: '2024-01-01', spotify_uri: 'spotify:album:x', spotify_url: 'https://s' })

    expect(webpush.sendNotification).toHaveBeenCalledTimes(2)
  })

  it('deletes subscription on 410 response', async () => {
    const webpush = getNotificationsMocks()
    const db = require('../src/db')
    const { sendWebPush } = require('../src/notifications')
    db.savePushSubscription({ endpoint: 'https://push.test/gone', p256dh: 'k', auth: 'a' })

    const err = new Error('Gone')
    err.statusCode = 410
    webpush.sendNotification.mockRejectedValueOnce(err)

    await sendWebPush({ artist_name: 'A', title: 'T', type: 'single', release_date: '2024-01-01', spotify_uri: 'spotify:album:x', spotify_url: 'https://s' })

    expect(db.getPushSubscriptions()).toHaveLength(0)
  })
})

describe('sendNtfy', () => {
  it('posts to ntfy when URL and topic configured', async () => {
    const db = require('../src/db')
    const { sendNtfy } = require('../src/notifications')
    db.setSetting('ntfy_url', 'http://ntfy.example')
    db.setSetting('ntfy_topic', 'mytopic')

    await sendNtfy({ artist_name: 'Artist', title: 'New EP', type: 'ep', release_date: '2024-01-01', spotify_url: 'https://s/album/x' })

    expect(fetch).toHaveBeenCalledWith(
      'http://ntfy.example/mytopic',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('skips ntfy when not configured', async () => {
    const { sendNtfy } = require('../src/notifications')
    await sendNtfy({ artist_name: 'A', title: 'T', type: 'album', release_date: '2024-01-01', spotify_url: 'https://s' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('sendEventWebPush', () => {
  it('sends event notification to all subscriptions', async () => {
    const webpush = getNotificationsMocks()
    const db = require('../src/db')
    const { sendEventWebPush } = require('../src/notifications')

    db.savePushSubscription({ endpoint: 'https://push.test/1', p256dh: 'key1', auth: 'auth1' })

    const future = new Date(Date.now() + 86400000).toISOString()
    await sendEventWebPush({
      artist_name: 'Radiohead', venue_city: 'Düsseldorf', venue_name: 'Merkur Arena',
      datetime: future, ticket_url: 'https://tickets.test', event_url: 'https://tm.test/1',
    })

    expect(webpush.sendNotification).toHaveBeenCalledTimes(1)
    const payload = JSON.parse(webpush.sendNotification.mock.calls[0][1])
    expect(payload.title).toContain('Radiohead')
    expect(payload.title).toContain('Düsseldorf')
  })
})

describe('sendEventNtfy', () => {
  it('posts to ntfy for events when configured', async () => {
    const db = require('../src/db')
    const { sendEventNtfy } = require('../src/notifications')
    db.setSetting('ntfy_url', 'http://ntfy.example')
    db.setSetting('ntfy_topic', 'mytopic')

    const future = new Date(Date.now() + 86400000).toISOString()
    await sendEventNtfy({
      artist_name: 'Radiohead', venue_city: 'Düsseldorf', venue_name: 'Merkur Arena',
      datetime: future, ticket_url: 'https://tickets.test', event_url: 'https://tm.test/1',
    })

    expect(fetch).toHaveBeenCalledWith(
      'http://ntfy.example/mytopic',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('skips ntfy for events when not configured', async () => {
    const { sendEventNtfy } = require('../src/notifications')
    const future = new Date(Date.now() + 86400000).toISOString()
    await sendEventNtfy({
      artist_name: 'A', venue_city: 'C', venue_name: 'V',
      datetime: future, ticket_url: null, event_url: 'https://tm.test/2',
    })
    expect(fetch).not.toHaveBeenCalled()
  })
})
