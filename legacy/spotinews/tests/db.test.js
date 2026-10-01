const path = require('path')

beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
})

afterEach(() => {
  try { require('../src/db')._closeDb() } catch (_) {}
  delete process.env.DB_PATH
})

describe('tokens', () => {
  it('saves and retrieves tokens', () => {
    const db = require('../src/db')
    db.saveTokens({ accessToken: 'acc', refreshToken: 'ref', expiresAt: 9999999 })
    const t = db.getTokens()
    expect(t.access_token).toBe('acc')
    expect(t.refresh_token).toBe('ref')
    expect(t.expires_at).toBe(9999999)
  })

  it('overwrites tokens on second save', () => {
    const db = require('../src/db')
    db.saveTokens({ accessToken: 'acc1', refreshToken: 'ref1', expiresAt: 1 })
    db.saveTokens({ accessToken: 'acc2', refreshToken: 'ref2', expiresAt: 2 })
    expect(db.getTokens().access_token).toBe('acc2')
  })

  it('clearTokens removes tokens', () => {
    const db = require('../src/db')
    db.saveTokens({ accessToken: 'a', refreshToken: 'b', expiresAt: 1 })
    db.clearTokens()
    expect(db.getTokens()).toBeUndefined()
  })
})

describe('releases', () => {
  it('inserts and retrieves a release', () => {
    const db = require('../src/db')
    db.insertRelease({
      id: 'abc123', artistId: 'art1', artistName: 'Artist', title: 'Album',
      type: 'album', releaseDate: '2024-01-01', spotifyUrl: 'https://spotify.com/album/abc123',
      spotifyUri: 'spotify:album:abc123', coverUrl: null,
    })
    const releases = db.getReleases()
    expect(releases).toHaveLength(1)
    expect(releases[0].title).toBe('Album')
  })

  it('ignores duplicate releases', () => {
    const db = require('../src/db')
    const release = {
      id: 'dup1', artistId: 'a', artistName: 'A', title: 'T', type: 'single',
      releaseDate: '2024-01-01', spotifyUrl: 'https://s', spotifyUri: 'spotify:album:dup1', coverUrl: null,
    }
    db.insertRelease(release)
    db.insertRelease(release)
    expect(db.getReleases()).toHaveLength(1)
  })

  it('getUnnotifiedReleases returns only notified_at NULL', () => {
    const db = require('../src/db')
    db.insertRelease({ id: 'r1', artistId: 'a', artistName: 'A', title: 'T1', type: 'album', releaseDate: '2024-01-01', spotifyUrl: 'https://s', spotifyUri: 'spotify:album:r1', coverUrl: null })
    db.insertRelease({ id: 'r2', artistId: 'a', artistName: 'A', title: 'T2', type: 'album', releaseDate: '2024-01-02', spotifyUrl: 'https://s', spotifyUri: 'spotify:album:r2', coverUrl: null })
    db.markNotified('r1')
    const unnotified = db.getUnnotifiedReleases()
    expect(unnotified).toHaveLength(1)
    expect(unnotified[0].id).toBe('r2')
  })
})

describe('push subscriptions', () => {
  it('saves and retrieves subscriptions', () => {
    const db = require('../src/db')
    db.savePushSubscription({ endpoint: 'https://push.example/1', p256dh: 'key', auth: 'auth' })
    expect(db.getPushSubscriptions()).toHaveLength(1)
  })

  it('ignores duplicate endpoint', () => {
    const db = require('../src/db')
    db.savePushSubscription({ endpoint: 'https://push.example/1', p256dh: 'k', auth: 'a' })
    db.savePushSubscription({ endpoint: 'https://push.example/1', p256dh: 'k2', auth: 'a2' })
    expect(db.getPushSubscriptions()).toHaveLength(1)
  })

  it('deletePushSubscription removes by endpoint', () => {
    const db = require('../src/db')
    db.savePushSubscription({ endpoint: 'https://push.example/del', p256dh: 'k', auth: 'a' })
    db.deletePushSubscription('https://push.example/del')
    expect(db.getPushSubscriptions()).toHaveLength(0)
  })
})

describe('settings', () => {
  it('saves and retrieves a setting', () => {
    const db = require('../src/db')
    db.setSetting('test_key', 'test_value')
    expect(db.getSetting('test_key')).toBe('test_value')
  })

  it('overwrites existing setting', () => {
    const db = require('../src/db')
    db.setSetting('k', 'v1')
    db.setSetting('k', 'v2')
    expect(db.getSetting('k')).toBe('v2')
  })

  it('returns null for missing setting', () => {
    const db = require('../src/db')
    expect(db.getSetting('nonexistent')).toBeNull()
  })
})

describe('events', () => {
  it('upserts and retrieves upcoming events', () => {
    const db = require('../src/db')
    const future = new Date(Date.now() + 86400000).toISOString()
    db.upsertEvent({
      id: 'evt1', artistName: 'Radiohead', venueName: 'Merkur Arena',
      venueCity: 'Düsseldorf', venueLat: 51.2277, venueLon: 6.7735,
      datetime: future, ticketUrl: 'https://tickets.test',
      eventUrl: 'https://tm.test/event/1', thumbUrl: 'https://img.test/thumb.jpg',
    })
    const events = db.getUpcomingEvents()
    expect(events).toHaveLength(1)
    expect(events[0].artist_name).toBe('Radiohead')
    expect(events[0].ticket_url).toBe('https://tickets.test')
    expect(events[0].event_url).toBe('https://tm.test/event/1')
  })

  it('upsertEvent ignores duplicate id', () => {
    const db = require('../src/db')
    const future = new Date(Date.now() + 86400000).toISOString()
    const evt = {
      id: 'evt2', artistName: 'Test', venueName: 'Venue', venueCity: 'City',
      venueLat: 0, venueLon: 0, datetime: future, ticketUrl: null,
      eventUrl: 'https://tm.test/2', thumbUrl: null,
    }
    db.upsertEvent(evt)
    db.upsertEvent(evt)
    expect(db.getUpcomingEvents()).toHaveLength(1)
  })

  it('getUpcomingEvents excludes past events', () => {
    const db = require('../src/db')
    const past = new Date(Date.now() - 86400000).toISOString()
    db.upsertEvent({
      id: 'past1', artistName: 'Old Band', venueName: 'V', venueCity: 'C',
      venueLat: 0, venueLon: 0, datetime: past, ticketUrl: null,
      eventUrl: 'https://tm.test/3', thumbUrl: null,
    })
    expect(db.getUpcomingEvents()).toHaveLength(0)
  })

  it('getUnnotifiedEvents returns unnotified future events only', () => {
    const db = require('../src/db')
    const future = new Date(Date.now() + 86400000).toISOString()
    db.upsertEvent({
      id: 'unnotified1', artistName: 'Band', venueName: 'V', venueCity: 'C',
      venueLat: 0, venueLon: 0, datetime: future, ticketUrl: null,
      eventUrl: 'https://tm.test/4', thumbUrl: null,
    })
    expect(db.getUnnotifiedEvents()).toHaveLength(1)
  })

  it('markEventNotified sets notified_at', () => {
    const db = require('../src/db')
    const future = new Date(Date.now() + 86400000).toISOString()
    db.upsertEvent({
      id: 'mark1', artistName: 'B', venueName: 'V', venueCity: 'C',
      venueLat: 0, venueLon: 0, datetime: future, ticketUrl: null,
      eventUrl: 'https://tm.test/5', thumbUrl: null,
    })
    db.markEventNotified('mark1')
    expect(db.getUnnotifiedEvents()).toHaveLength(0)
  })
})
