const request = require('supertest')

vi.mock('../src/scheduler', () => ({ startScheduler: vi.fn(), scheduleEventsCron: vi.fn() }))
vi.mock('../src/notifications', () => ({ initVapid: vi.fn(() => 'pub_key'), sendWebPush: vi.fn(), sendNtfy: vi.fn() }))
vi.mock('../src/sync', () => ({
  runSync: vi.fn().mockResolvedValue(undefined),
  runReleaseSync: vi.fn().mockResolvedValue(undefined),
  runEventsSync: vi.fn().mockResolvedValue(undefined),
}))

beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  process.env.SPOTIFY_CLIENT_ID = 'cid'
  process.env.SPOTIFY_CLIENT_SECRET = 'csec'
})

afterEach(() => {
  vi.clearAllMocks()
  try { require('../src/db')._closeDb() } catch (_) {}
  delete process.env.DB_PATH
  delete process.env.SPOTIFY_CLIENT_ID
  delete process.env.SPOTIFY_CLIENT_SECRET
})

describe('GET /api/status', () => {
  it('returns authenticated false when no tokens', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/status')
    expect(res.status).toBe(200)
    expect(res.body.authenticated).toBe(false)
  })

  it('returns authenticated true when tokens exist', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.saveTokens({ accessToken: 'a', refreshToken: 'r', expiresAt: 9999999999 })
    const res = await request(app).get('/api/status')
    expect(res.body.authenticated).toBe(true)
  })
})

describe('GET /api/releases', () => {
  it('returns empty array when no releases', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/releases')
    expect(res.status).toBe(200)
    expect(res.body).toEqual([])
  })
})

describe('POST /api/sync', () => {
  it('returns 202 and starts sync', async () => {
    const app = require('../src/server')
    const res = await request(app).post('/api/sync')
    expect(res.status).toBe(202)
  })
})

describe('POST /api/push-subscribe', () => {
  it('stores subscription and returns 201', async () => {
    const app = require('../src/server')
    const res = await request(app)
      .post('/api/push-subscribe')
      .send({ endpoint: 'https://push.test/sub', keys: { p256dh: 'key', auth: 'auth' } })
    expect(res.status).toBe(201)
  })

  it('returns 400 when keys missing', async () => {
    const app = require('../src/server')
    const res = await request(app).post('/api/push-subscribe').send({ endpoint: 'https://push.test/sub' })
    expect(res.status).toBe(400)
  })
})

describe('DELETE /api/push-subscribe', () => {
  it('removes subscription', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.savePushSubscription({ endpoint: 'https://push.test/del', p256dh: 'k', auth: 'a' })
    const res = await request(app).delete('/api/push-subscribe').send({ endpoint: 'https://push.test/del' })
    expect(res.status).toBe(200)
    expect(db.getPushSubscriptions()).toHaveLength(0)
  })
})

describe('GET /api/vapid-public-key', () => {
  it('returns public key', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.setSetting('vapid_public_key', 'test_pub_key')
    const res = await request(app).get('/api/vapid-public-key')
    expect(res.body.publicKey).toBe('test_pub_key')
  })
})

describe('GET /api/settings', () => {
  it('returns settings object', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/settings')
    expect(res.status).toBe(200)
    expect(res.body).toHaveProperty('ntfyUrl')
    expect(res.body).toHaveProperty('ntfyTopic')
  })
})

describe('POST /api/settings', () => {
  it('saves ntfy config', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    await request(app).post('/api/settings').send({ ntfyUrl: 'http://ntfy.local', ntfyTopic: 'test' })
    expect(db.getSetting('ntfy_url')).toBe('http://ntfy.local')
    expect(db.getSetting('ntfy_topic')).toBe('test')
  })
})

describe('DELETE /api/auth', () => {
  it('clears tokens', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.saveTokens({ accessToken: 'a', refreshToken: 'r', expiresAt: 9999999 })
    await request(app).delete('/api/auth')
    expect(db.getTokens()).toBeUndefined()
  })
})

describe('GET /auth/login', () => {
  it('redirects to Spotify', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/auth/login')
    expect(res.status).toBe(302)
    expect(res.headers.location).toContain('accounts.spotify.com/authorize')
  })
})

describe('GET /api/events', () => {
  it('returns empty array when no events', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/events')
    expect(res.status).toBe(200)
    expect(res.body).toEqual([])
  })

  it('returns upcoming events', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    const future = new Date(Date.now() + 86400000).toISOString()
    db.upsertEvent({
      id: 'evt1', artistName: 'Radiohead', venueName: 'Merkur Arena',
      venueCity: 'Düsseldorf', venueLat: 51.2277, venueLon: 6.7735,
      datetime: future, ticketUrl: 'https://tm.test/1',
      eventUrl: 'https://tm.test/1', thumbUrl: null,
    })
    const res = await request(app).get('/api/events')
    expect(res.status).toBe(200)
    expect(res.body).toHaveLength(1)
    expect(res.body[0].artist_name).toBe('Radiohead')
  })
})

describe('GET /api/settings — events location', () => {
  it('returns default location values', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/settings')
    expect(res.body.eventsLat).toBe('51.2217')
    expect(res.body.eventsLon).toBe('6.7762')
    expect(res.body.eventsRadiusKm).toBe('65')
  })
})

describe('POST /api/settings — events location', () => {
  it('saves and returns updated location settings', async () => {
    const app = require('../src/server')
    await request(app)
      .post('/api/settings')
      .send({ eventsLat: '48.1351', eventsLon: '11.5820', eventsRadiusKm: '50' })

    const res = await request(app).get('/api/settings')
    expect(res.body.eventsLat).toBe('48.1351')
    expect(res.body.eventsRadiusKm).toBe('50')
  })
})

describe('GET /api/settings — events sync interval', () => {
  it('returns eventsSyncIntervalHours defaulting to 24', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/settings')
    expect(res.status).toBe(200)
    expect(res.body.eventsSyncIntervalHours).toBe(24)
  })
})

describe('POST /api/settings — events sync interval', () => {
  it('saves eventsSyncIntervalHours and calls scheduleEventsCron', async () => {
    const schedulerModule = require('../src/scheduler')
    const scheduleEventsCron = vi.spyOn(schedulerModule, 'scheduleEventsCron').mockImplementation(() => {})
    const app = require('../src/server')
    const res = await request(app).post('/api/settings').send({ eventsSyncIntervalHours: 12 })
    expect(res.status).toBe(200)
    const get = await request(app).get('/api/settings')
    expect(get.body.eventsSyncIntervalHours).toBe(12)
    expect(scheduleEventsCron).toHaveBeenCalledWith(12)
    scheduleEventsCron.mockRestore()
  })

  it('defaults to 24 for invalid interval values', async () => {
    const schedulerModule = require('../src/scheduler')
    const spy = vi.spyOn(schedulerModule, 'scheduleEventsCron').mockImplementation(() => {})
    const db = require('../src/db')
    const app = require('../src/server')
    await request(app).post('/api/settings').send({ eventsSyncIntervalHours: 99 })
    expect(db.getSetting('events_sync_interval_hours')).toBe('24')
    spy.mockRestore()
  })

  it('accepts 72h and 168h as valid interval values', async () => {
    const schedulerModule = require('../src/scheduler')
    const spy = vi.spyOn(schedulerModule, 'scheduleEventsCron').mockImplementation(() => {})
    const db = require('../src/db')
    const app = require('../src/server')
    await request(app).post('/api/settings').send({ eventsSyncIntervalHours: 72 })
    expect(db.getSetting('events_sync_interval_hours')).toBe('72')
    await request(app).post('/api/settings').send({ eventsSyncIntervalHours: 168 })
    expect(db.getSetting('events_sync_interval_hours')).toBe('168')
    spy.mockRestore()
  })
})

describe('GET /api/settings — metadataProvider', () => {
  it('returns eventim as default', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/settings')
    expect(res.body.metadataProvider).toBe('eventim')
  })
})

describe('POST /api/settings — metadataProvider', () => {
  it('saves jambase as metadata provider', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    await request(app).post('/api/settings').send({ metadataProvider: 'jambase' })
    expect(db.getSetting('metadata_provider')).toBe('jambase')
  })

  it('ignores invalid metadata provider values', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    await request(app).post('/api/settings').send({ metadataProvider: 'napster' })
    expect(db.getSetting('metadata_provider')).toBeNull()
  })
})

describe('POST /api/sync/releases', () => {
  it('returns 202', async () => {
    const app = require('../src/server')
    const res = await request(app).post('/api/sync/releases')
    expect(res.status).toBe(202)
  })
})

describe('POST /api/sync/events', () => {
  it('returns 202', async () => {
    const app = require('../src/server')
    const res = await request(app).post('/api/sync/events')
    expect(res.status).toBe(202)
  })
})

describe('GET /api/events — festival grouping', () => {
  it('groups multiple artists at same venue+date into festival card', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    const future = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    db.upsertEvent({ id: 'f1', artistName: 'Erra', eventName: 'Fest 2026', venueName: 'Rock Venue', venueCity: 'Cologne', venueLat: 50.93, venueLon: 6.95, datetime: `${future}T20:00:00`, ticketUrl: 'https://t.test/1', eventUrl: 'https://t.test/1', thumbUrl: null })
    db.upsertEvent({ id: 'f2', artistName: 'Aviana', eventName: 'Fest 2026', venueName: 'Rock Venue', venueCity: 'Cologne', venueLat: 50.93, venueLon: 6.95, datetime: `${future}T20:00:00`, ticketUrl: null, eventUrl: 'https://t.test/2', thumbUrl: null })
    const res = await request(app).get('/api/events')
    expect(res.status).toBe(200)
    expect(res.body).toHaveLength(1)
    expect(res.body[0].is_festival).toBe(true)
    expect(res.body[0].festival_name).toBe('Fest 2026')
    expect(res.body[0].artist_name).toContain('Erra')
    expect(res.body[0].artist_name).toContain('Aviana')
    expect(res.body[0].ticket_url).toBe('https://t.test/1')
  })

  it('keeps separate cards for artists at different venues', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    const future = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    db.upsertEvent({ id: 'g1', artistName: 'Erra', eventName: null, venueName: 'Venue A', venueCity: 'Cologne', venueLat: 50.93, venueLon: 6.95, datetime: `${future}T20:00:00`, ticketUrl: null, eventUrl: '', thumbUrl: null })
    db.upsertEvent({ id: 'g2', artistName: 'Aviana', eventName: null, venueName: 'Venue B', venueCity: 'Hamburg', venueLat: 53.55, venueLon: 10.00, datetime: `${future}T20:00:00`, ticketUrl: null, eventUrl: '', thumbUrl: null })
    const res = await request(app).get('/api/events')
    expect(res.body).toHaveLength(2)
    expect(res.body.every(e => !e.is_festival)).toBe(true)
  })

  it('uses venue_name as festival name when event_name matches artist', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    const future = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    db.upsertEvent({ id: 'h1', artistName: 'Erra', eventName: 'Erra', venueName: 'Big Venue', venueCity: 'Berlin', venueLat: 52.52, venueLon: 13.40, datetime: `${future}T20:00:00`, ticketUrl: null, eventUrl: '', thumbUrl: null })
    db.upsertEvent({ id: 'h2', artistName: 'Aviana', eventName: 'Aviana', venueName: 'Big Venue', venueCity: 'Berlin', venueLat: 52.52, venueLon: 13.40, datetime: `${future}T20:00:00`, ticketUrl: null, eventUrl: '', thumbUrl: null })
    const res = await request(app).get('/api/events')
    const festival = res.body.find(e => e.is_festival)
    expect(festival).toBeDefined()
    expect(festival.festival_name).toBe('Big Venue')
  })
})
