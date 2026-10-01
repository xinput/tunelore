beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
})

afterEach(() => {
  vi.clearAllMocks()
  try { require('../src/db')._closeDb() } catch (_) {}
  delete process.env.DB_PATH
})

function getMocks() {
  // Load spotify first, then replace its exports with vi.fn() stubs
  const spotify = require('../src/spotify')
  spotify.getFollowedArtists = vi.fn()
  spotify.getArtistAlbums = vi.fn()

  const notifications = require('../src/notifications')
  notifications.sendWebPush = vi.fn().mockResolvedValue(undefined)
  notifications.sendNtfy = vi.fn().mockResolvedValue(undefined)

  return { spotify, notifications }
}

describe('getLookbackDate', () => {
  it('returns 3 months ago when last_checked is null', () => {
    const { getLookbackDate } = require('../src/sync')
    const result = getLookbackDate()
    const threeMonthsAgo = new Date()
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
    expect(result).toBe(threeMonthsAgo.toISOString().split('T')[0])
  })

  it('returns ISO date of last_checked when set', () => {
    const db = require('../src/db')
    const { getLookbackDate } = require('../src/sync')
    const ts = new Date('2024-02-15').getTime()
    db.setSetting('last_checked', String(ts))
    expect(getLookbackDate()).toBe('2024-02-15')
  })
})

describe('runSync', () => {
  it('inserts new releases and sends notifications', async () => {
    const { spotify, notifications } = getMocks()
    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Artist One' }])
    spotify.getArtistAlbums.mockResolvedValue([{
      id: 'alb1', title: 'New Album', type: 'album', releaseDate: '2024-03-01',
      spotifyUrl: 'https://open.spotify.com/album/alb1', spotifyUri: 'spotify:album:alb1', coverUrl: null,
    }])

    await runSync()

    expect(db.getReleases()).toHaveLength(1)
    expect(notifications.sendWebPush).toHaveBeenCalledTimes(1)
    expect(notifications.sendNtfy).toHaveBeenCalledTimes(1)
    expect(db.getReleases()[0].notified_at).not.toBeNull()
  })

  it('aborts on Spotify 429 rate limit', async () => {
    const { spotify } = getMocks()
    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'A' }, { id: 'a2', name: 'B' }])
    spotify.getArtistAlbums
      .mockRejectedValueOnce(Object.assign(new Error('Rate limited'), { status: 429 }))

    await runSync()

    expect(spotify.getArtistAlbums).toHaveBeenCalledTimes(1)
  })

  it('updates last_checked after successful sync', async () => {
    const { spotify } = getMocks()
    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([])

    const before = Date.now()
    await runSync()
    const after = Date.now()

    const lastChecked = parseInt(db.getSetting('last_checked'))
    expect(lastChecked).toBeGreaterThanOrEqual(before)
    expect(lastChecked).toBeLessThanOrEqual(after)
  })

  it('does not crash when getFollowedArtists fails', async () => {
    const { spotify } = getMocks()
    const { runSync } = require('../src/sync')
    spotify.getFollowedArtists.mockRejectedValue(new Error('Network error'))
    await expect(runSync()).resolves.not.toThrow()
  })
})

describe('runSync — events', () => {
  it('uses TM as fallback when Eventim errors and fallback is enabled', async () => {
    const { spotify, notifications } = getMocks()
    const eventsModule = require('../src/events')
    const future = new Date(Date.now() + 86400000).toISOString()
    eventsModule.fetchEventimEventsForArtists = vi.fn().mockResolvedValue({ events: [], hadError: true })
    eventsModule.fetchNearbyEvents = vi.fn().mockResolvedValue([])
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([{
      id: 'evt1', artistName: 'Radiohead', venueName: 'Venue', venueCity: 'Düsseldorf',
      venueLat: 51.22, venueLon: 6.77, datetime: future,
      ticketUrl: 'https://tm.test/1', eventUrl: 'https://tm.test/1', thumbUrl: null,
    }])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.2217, lon: 6.7762, radiusKm: 65 })
    eventsModule.fetchJambaseEventsForArtists = vi.fn().mockResolvedValue([])
    eventsModule.deduplicateEvents = vi.fn().mockImplementation(arr => arr)

    notifications.sendEventWebPush = vi.fn().mockResolvedValue(undefined)
    notifications.sendEventNtfy = vi.fn().mockResolvedValue(undefined)

    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    process.env.TICKETMASTER_API_KEY = 'test_key'
    db.setSetting('events_fallback_providers', 'true')
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Radiohead' }])
    spotify.getArtistAlbums.mockResolvedValue([])

    await runSync()

    expect(eventsModule.fetchNearbyEvents).toHaveBeenCalledWith(51.2217, 6.7762, 65)
    expect(db.getUpcomingEvents()).toHaveLength(1)
    expect(notifications.sendEventWebPush).toHaveBeenCalledTimes(1)

    delete process.env.TICKETMASTER_API_KEY
  })

  it('skips TM/JB when Eventim succeeds (no fallback needed)', async () => {
    const { spotify } = getMocks()
    const eventsModule = require('../src/events')
    eventsModule.fetchEventimEventsForArtists = vi.fn().mockResolvedValue({ events: [], hadError: false })
    eventsModule.fetchNearbyEvents = vi.fn()
    eventsModule.fetchJambaseEventsForArtists = vi.fn()
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.deduplicateEvents = vi.fn().mockReturnValue([])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.2217, lon: 6.7762, radiusKm: 65 })

    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    process.env.TICKETMASTER_API_KEY = 'test_key'
    process.env.JAMBASE_API_KEY = 'jb_key'
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Radiohead' }])
    spotify.getArtistAlbums.mockResolvedValue([])

    await runSync()

    expect(eventsModule.fetchNearbyEvents).not.toHaveBeenCalled()
    expect(eventsModule.fetchJambaseEventsForArtists).not.toHaveBeenCalled()

    delete process.env.TICKETMASTER_API_KEY
    delete process.env.JAMBASE_API_KEY
  })

  it('skips TM/JB when fallback is disabled even if Eventim errors', async () => {
    const { spotify } = getMocks()
    const eventsModule = require('../src/events')
    eventsModule.fetchEventimEventsForArtists = vi.fn().mockResolvedValue({ events: [], hadError: true })
    eventsModule.fetchNearbyEvents = vi.fn()
    eventsModule.fetchJambaseEventsForArtists = vi.fn()
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.deduplicateEvents = vi.fn().mockReturnValue([])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.2217, lon: 6.7762, radiusKm: 65 })

    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    process.env.TICKETMASTER_API_KEY = 'test_key'
    process.env.JAMBASE_API_KEY = 'jb_key'
    // fallback_providers NOT set (defaults to false)
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Radiohead' }])
    spotify.getArtistAlbums.mockResolvedValue([])

    await runSync()

    expect(eventsModule.fetchNearbyEvents).not.toHaveBeenCalled()
    expect(eventsModule.fetchJambaseEventsForArtists).not.toHaveBeenCalled()

    delete process.env.TICKETMASTER_API_KEY
    delete process.env.JAMBASE_API_KEY
  })

  it('uses JB as fallback when Eventim errors, fallback enabled, TM key absent', async () => {
    process.env.JAMBASE_API_KEY = 'jb_key'
    const { spotify } = getMocks()
    const eventsModule = require('../src/events')

    eventsModule.fetchEventimEventsForArtists = vi.fn().mockResolvedValue({ events: [], hadError: true })
    eventsModule.fetchNearbyEvents = vi.fn()
    eventsModule.fetchJambaseEventsForArtists = vi.fn().mockResolvedValue([])
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.deduplicateEvents = vi.fn().mockReturnValue([])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.2217, lon: 6.7762, radiusKm: 65 })

    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.setSetting('events_fallback_providers', 'true')
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Radiohead' }])
    spotify.getArtistAlbums.mockResolvedValue([])

    await runSync()

    expect(eventsModule.fetchNearbyEvents).not.toHaveBeenCalled()
    expect(eventsModule.fetchJambaseEventsForArtists).toHaveBeenCalledWith(
      [{ id: 'a1', name: 'Radiohead' }],
      { lat: 51.2217, lon: 6.7762, radiusKm: 65 }
    )

    delete process.env.JAMBASE_API_KEY
  })
})

describe('syncEvents — metadata provider ordering', () => {
  it('puts jambase events first when preferredProvider is jambase and fallback active', async () => {
    process.env.JAMBASE_API_KEY = 'jb_key'
    process.env.TICKETMASTER_API_KEY = 'tm_key'
    const db = require('../src/db')
    db.setSetting('events_fallback_providers', 'true')
    const eventsModule = require('../src/events')
    const tmEvt = { id: 'tm1', artistName: 'A', eventName: 'E', datetime: '2027-06-14T20:00:00', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, ticketUrl: null, eventUrl: '', thumbUrl: null }
    const jbEvt = { id: 'jb1', artistName: 'A', eventName: 'E', datetime: '2027-06-14T20:00:00', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, ticketUrl: 'https://jb.test', eventUrl: '', thumbUrl: null }
    eventsModule.fetchEventimEventsForArtists = vi.fn().mockResolvedValue({ events: [], hadError: true })
    eventsModule.fetchNearbyEvents = vi.fn().mockResolvedValue([])
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([tmEvt])
    eventsModule.fetchJambaseEventsForArtists = vi.fn().mockResolvedValue([jbEvt])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.22, lon: 6.77, radiusKm: 65 })
    const capturedFirst = []
    eventsModule.deduplicateEvents = vi.fn().mockImplementation(arr => { capturedFirst.push(arr[0]?.id); return [] })
    const { syncEvents } = require('../src/sync')
    await syncEvents([{ id: 'a1', name: 'A' }], 'jambase')
    expect(capturedFirst[0]).toBe('jb1')
    delete process.env.JAMBASE_API_KEY
    delete process.env.TICKETMASTER_API_KEY
  })
})

describe('runEventsSync', () => {
  it('fetches artists, calls syncEvents, and writes last_events_sync', async () => {
    const { spotify } = getMocks()
    const eventsModule = require('../src/events')
    eventsModule.fetchEventimEventsForArtists = vi.fn().mockResolvedValue({ events: [], hadError: false })
    eventsModule.fetchNearbyEvents = vi.fn().mockResolvedValue([])
    eventsModule.fetchJambaseEventsForArtists = vi.fn().mockResolvedValue([])
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.deduplicateEvents = vi.fn().mockReturnValue([])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.2217, lon: 6.7762, radiusKm: 65 })

    const db = require('../src/db')
    const { runEventsSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Radiohead' }])

    const before = Date.now()
    await runEventsSync()
    const after = Date.now()

    expect(eventsModule.fetchEventimEventsForArtists).toHaveBeenCalled()
    const lastEventSync = parseInt(db.getSetting('last_events_sync'))
    expect(lastEventSync).toBeGreaterThanOrEqual(before)
    expect(lastEventSync).toBeLessThanOrEqual(after)
  })

  it('does not crash when getFollowedArtists fails', async () => {
    const { spotify } = getMocks()
    const { runEventsSync } = require('../src/sync')
    spotify.getFollowedArtists.mockRejectedValue(new Error('Network error'))
    await expect(runEventsSync()).resolves.not.toThrow()
  })
})
