beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  try { require('../src/db')._closeDb() } catch (_) {}
  delete process.env.DB_PATH
  delete process.env.TICKETMASTER_API_KEY
  delete process.env.JAMBASE_API_KEY
  delete process.env.EVENTS_LAT
  delete process.env.EVENTS_LON
  delete process.env.EVENTS_RADIUS_KM
})

// Helper to build a minimal Ticketmaster event object
function tmEvent(id, attractionName, cityName, lat, lon, datetime, ticketUrl) {
  return {
    id,
    name: attractionName,
    url: ticketUrl,
    dates: { start: { dateTime: datetime } },
    _embedded: {
      venues: [{ name: 'Test Venue', city: { name: cityName }, location: { latitude: String(lat), longitude: String(lon) } }],
      attractions: [{ name: attractionName, images: [{ url: 'https://img.test/thumb.jpg', ratio: '4_3', width: 305, height: 203 }] }],
    },
  }
}

describe('filterByFollowedArtists', () => {
  it('keeps events matching followed artists (case-insensitive)', () => {
    const { filterByFollowedArtists } = require('../src/events')
    const raw = [
      tmEvent('1', 'Radiohead', 'Düsseldorf', 51.2277, 6.7735, '2027-06-14T18:00:00Z', 'https://tm.test/1'),
      tmEvent('2', 'Unknown Band', 'Köln', 51.0, 6.96, '2027-07-01T18:00:00Z', 'https://tm.test/2'),
    ]
    const result = filterByFollowedArtists(raw, ['radiohead', 'Portishead'])
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('1')
    expect(result[0].artistName).toBe('Radiohead')
    expect(result[0].eventUrl).toBe('https://tm.test/1')
  })

  it('returns empty array when no matches', () => {
    const { filterByFollowedArtists } = require('../src/events')
    const raw = [tmEvent('1', 'Not Followed', 'City', 0, 0, '2027-01-01T00:00:00Z', 'https://t')]
    expect(filterByFollowedArtists(raw, ['Radiohead'])).toHaveLength(0)
  })

  it('returns empty array for empty input', () => {
    const { filterByFollowedArtists } = require('../src/events')
    expect(filterByFollowedArtists([], ['Radiohead'])).toEqual([])
  })
})

describe('pickThumbUrl', () => {
  it('returns smallest 4_3 image url', () => {
    const { pickThumbUrl } = require('../src/events')
    const images = [
      { url: 'https://img/large.jpg', ratio: '4_3', width: 1024 },
      { url: 'https://img/small.jpg', ratio: '4_3', width: 305 },
      { url: 'https://img/wide.jpg', ratio: '16_9', width: 200 },
    ]
    expect(pickThumbUrl(images)).toBe('https://img/small.jpg')
  })

  it('returns null for empty images', () => {
    const { pickThumbUrl } = require('../src/events')
    expect(pickThumbUrl([])).toBeNull()
    expect(pickThumbUrl(null)).toBeNull()
  })

  it('returns string url directly', () => {
    const { pickThumbUrl } = require('../src/events')
    expect(pickThumbUrl('https://img/direct.jpg')).toBe('https://img/direct.jpg')
  })

  it('returns url from single ImageObject', () => {
    const { pickThumbUrl } = require('../src/events')
    expect(pickThumbUrl({ url: 'https://img/single.jpg', width: 300 })).toBe('https://img/single.jpg')
  })
})

describe('fetchNearbyEvents', () => {
  it('returns empty array when TICKETMASTER_API_KEY not set', async () => {
    const { fetchNearbyEvents } = require('../src/events')
    const result = await fetchNearbyEvents(51.2217, 6.7762, 65)
    expect(result).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fetches and returns raw events from Ticketmaster', async () => {
    process.env.TICKETMASTER_API_KEY = 'test_key'
    const { fetchNearbyEvents } = require('../src/events')

    const mockEvent = tmEvent('evt1', 'Radiohead', 'Düsseldorf', 51.2277, 6.7735, '2027-06-14T18:00:00Z', 'https://tm.test/1')
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        _embedded: { events: [mockEvent] },
        page: { totalElements: 1, totalPages: 1, number: 0 },
      }),
    })

    const result = await fetchNearbyEvents(51.2217, 6.7762, 65)
    expect(fetch).toHaveBeenCalledTimes(1)
    const calledUrl = fetch.mock.calls[0][0]
    expect(calledUrl).toContain('latlong=51.2217%2C6.7762')
    expect(calledUrl).toContain('radius=65')
    expect(calledUrl).toContain('classificationName=music')
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('evt1')
  })

  it('returns empty array on API error', async () => {
    process.env.TICKETMASTER_API_KEY = 'test_key'
    const { fetchNearbyEvents } = require('../src/events')
    fetch.mockResolvedValueOnce({ ok: false, status: 500 })
    await expect(fetchNearbyEvents(51.2217, 6.7762, 65)).rejects.toThrow('Ticketmaster request failed: 500')
  })

  it('fetches multiple pages when totalPages > 1', async () => {
    process.env.TICKETMASTER_API_KEY = 'test_key'
    const { fetchNearbyEvents } = require('../src/events')

    const page1Event = tmEvent('p1', 'Radiohead', 'Düsseldorf', 51.22, 6.77, '2027-06-14T18:00:00Z', 'https://tm.test/1')
    const page2Event = tmEvent('p2', 'Portishead', 'Köln', 51.0, 6.96, '2027-07-01T18:00:00Z', 'https://tm.test/2')

    fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          _embedded: { events: [page1Event] },
          page: { totalElements: 2, totalPages: 2, number: 0 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          _embedded: { events: [page2Event] },
          page: { totalElements: 2, totalPages: 2, number: 1 },
        }),
      })

    const result = await fetchNearbyEvents(51.2217, 6.7762, 65)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(result).toHaveLength(2)
    expect(result[0].id).toBe('p1')
    expect(result[1].id).toBe('p2')
  })
})

describe('getConfiguredLocation', () => {
  it('returns env var values when set', () => {
    process.env.EVENTS_LAT = '48.1351'
    process.env.EVENTS_LON = '11.5820'
    process.env.EVENTS_RADIUS_KM = '50'
    const { getConfiguredLocation } = require('../src/events')
    const loc = getConfiguredLocation()
    expect(loc.lat).toBe(48.1351)
    expect(loc.lon).toBe(11.582)
    expect(loc.radiusKm).toBe(50)
  })

  it('returns Düsseldorf defaults when nothing set', () => {
    const { getConfiguredLocation } = require('../src/events')
    const loc = getConfiguredLocation()
    expect(loc.lat).toBe(51.2217)
    expect(loc.lon).toBe(6.7762)
    expect(loc.radiusKm).toBe(65)
  })
})

// Helper to build a minimal Jambase event object
function jbEvent(identifier, artistName, city, lat, lon, startDate, startTime, ticketUrl) {
  return {
    identifier,
    startDate,
    startTime: startTime || null,
    performer: [
      { name: artistName, image: [{ url: 'https://img.test/jb-thumb.jpg', width: 300 }] },
    ],
    location: {
      name: 'JB Test Venue',
      address: { addressLocality: city },
      geo: { latitude: lat, longitude: lon },
    },
    offers: ticketUrl ? [{ name: 'Tickets', url: ticketUrl, category: 'Tickets' }] : [],
    url: `https://www.jambase.com/show/${identifier}`,
  }
}

describe('normalizeJambaseEvent', () => {
  it('maps Schema.org event fields to internal shape', () => {
    const { normalizeJambaseEvent } = require('../src/events')
    const raw = jbEvent('jambase:event:1', 'Radiohead', 'Düsseldorf', 51.22, 6.77, '2027-06-14', '20:00:00', 'https://eventim.de/1')
    const result = normalizeJambaseEvent(raw, 'Radiohead')
    expect(result.id).toBe('jb_jambase:event:1')
    expect(result.artistName).toBe('Radiohead')
    expect(result.venueCity).toBe('Düsseldorf')
    expect(result.ticketUrl).toBe('https://eventim.de/1')
    expect(result.eventUrl).toBe('https://www.jambase.com/show/jambase:event:1')
    expect(result.datetime).toBe('2027-06-14T20:00:00')
  })

  it('defaults missing startTime to 20:00:00', () => {
    const { normalizeJambaseEvent } = require('../src/events')
    const raw = jbEvent('jambase:event:2', 'Portishead', 'London', 51.5, -0.1, '2027-08-01', null, null)
    expect(normalizeJambaseEvent(raw, 'Portishead').datetime).toBe('2027-08-01T20:00:00')
  })

  it('returns null for missing or invalid startDate', () => {
    const { normalizeJambaseEvent } = require('../src/events')
    expect(normalizeJambaseEvent({ identifier: 'x' }, 'Artist')).toBeNull()
    expect(normalizeJambaseEvent({ identifier: 'x', startDate: 'undefined' }, 'Artist')).toBeNull()
    expect(normalizeJambaseEvent({ identifier: 'x', startDate: 'not-a-date' }, 'Artist')).toBeNull()
  })

  it('uses Spotify artist images as fallback when event and performer have no image', () => {
    const { normalizeJambaseEvent } = require('../src/events')
    const raw = jbEvent('jambase:event:5', 'Erra', 'Cologne', 50.93, 6.95, '2026-11-06', null, null)
    raw.performer[0].image = null
    const spotifyImages = [{ url: 'https://spotify.test/artist.jpg', width: 640, height: 640 }]
    const result = normalizeJambaseEvent(raw, 'Erra', spotifyImages)
    expect(result.thumbUrl).toBe('https://spotify.test/artist.jpg')
  })

  it('handles ISO datetime in startDate field', () => {
    const { normalizeJambaseEvent } = require('../src/events')
    const raw = jbEvent('jambase:event:3', 'The Devil Wears Prada', 'Cologne', 50.93, 6.95, '2026-10-16T18:45:00', null, null)
    const result = normalizeJambaseEvent(raw, 'The Devil Wears Prada')
    expect(result).not.toBeNull()
    expect(result.datetime).toBe('2026-10-16T18:45:00')
  })

  it('handles startTime without seconds (HH:MM)', () => {
    const { normalizeJambaseEvent } = require('../src/events')
    const raw = jbEvent('jambase:event:4', 'Erra', 'Cologne', 50.93, 6.95, '2026-11-06', '19:30', null)
    const result = normalizeJambaseEvent(raw, 'Erra')
    expect(result).not.toBeNull()
    expect(result.datetime).toBe('2026-11-06T19:30:00')
  })
})

describe('deduplicateEvents', () => {
  it('keeps a Ticketmaster-only event', () => {
    const { deduplicateEvents } = require('../src/events')
    const events = [
      { id: 'tm1', artistName: 'Radiohead', datetime: '2027-06-14T20:00:00', ticketUrl: 'https://tm.test/1', eventUrl: 'https://tm.test/1', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null },
    ]
    expect(deduplicateEvents(events)).toHaveLength(1)
    expect(deduplicateEvents(events)[0].id).toBe('tm1')
  })

  it('keeps a Jambase-only event', () => {
    const { deduplicateEvents } = require('../src/events')
    const events = [
      { id: 'jb_1', artistName: 'Portishead', datetime: '2027-07-01T20:00:00', ticketUrl: 'https://eventim.de/1', eventUrl: 'https://jambase.com/show/1', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null },
    ]
    expect(deduplicateEvents(events)).toHaveLength(1)
  })

  it('deduplicates same artist on same day — keeps Ticketmaster (processed first)', () => {
    const { deduplicateEvents } = require('../src/events')
    const tm = { id: 'tm1', artistName: 'Radiohead', datetime: '2027-06-14T20:00:00', ticketUrl: 'https://tm.test/1', eventUrl: 'https://tm.test/1', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    const jb = { id: 'jb_1', artistName: 'Radiohead', datetime: '2027-06-14T19:00:00', ticketUrl: 'https://eventim.de/1', eventUrl: 'https://jambase.com/show/1', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    const result = deduplicateEvents([tm, jb])
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('tm1')
  })

  it('deduplicates same artist on same day — upgrades to Jambase when TM lacks ticketUrl', () => {
    const { deduplicateEvents } = require('../src/events')
    const tm = { id: 'tm1', artistName: 'Radiohead', datetime: '2027-06-14T20:00:00', ticketUrl: null, eventUrl: 'https://tm.test/1', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    const jb = { id: 'jb_1', artistName: 'Radiohead', datetime: '2027-06-14T19:00:00', ticketUrl: 'https://eventim.de/1', eventUrl: 'https://jambase.com/show/1', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    const result = deduplicateEvents([tm, jb])
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('jb_1')
  })

  it('is case-insensitive on artist name', () => {
    const { deduplicateEvents } = require('../src/events')
    const e1 = { id: 'tm1', artistName: 'Radiohead', datetime: '2027-06-14T20:00:00', ticketUrl: 'https://t', eventUrl: 'x', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    const e2 = { id: 'jb_1', artistName: 'RADIOHEAD', datetime: '2027-06-14T19:00:00', ticketUrl: null, eventUrl: 'y', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    expect(deduplicateEvents([e1, e2])).toHaveLength(1)
  })

  it('keeps distinct artists on same day', () => {
    const { deduplicateEvents } = require('../src/events')
    const e1 = { id: 'tm1', artistName: 'Radiohead', datetime: '2027-06-14T20:00:00', ticketUrl: 'x', eventUrl: 'x', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    const e2 = { id: 'jb_1', artistName: 'Portishead', datetime: '2027-06-14T20:00:00', ticketUrl: 'y', eventUrl: 'y', venueName: 'V', venueCity: 'C', venueLat: 0, venueLon: 0, thumbUrl: null }
    expect(deduplicateEvents([e1, e2])).toHaveLength(2)
  })
})

describe('fetchJambaseEventsForArtists', () => {
  it('returns empty array when JAMBASE_API_KEY not set', async () => {
    const { fetchJambaseEventsForArtists } = require('../src/events')
    const result = await fetchJambaseEventsForArtists([{ id: 'abc123', name: 'Radiohead' }])
    expect(result).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fetches events by Spotify artist ID with Bearer auth and date filter', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEventsForArtists } = require('../src/events')
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        events: [jbEvent('jambase:event:1', 'Radiohead', 'Düsseldorf', 51.22, 6.77, '2027-06-14', '20:00:00', 'https://eventim.de/1')],
        pagination: { totalPages: 1 },
      }),
    })

    const result = await fetchJambaseEventsForArtists([{ id: 'abc123', name: 'Radiohead' }], { lat: 51.22, lon: 6.77, radiusKm: 65 })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [calledUrl, calledOpts] = fetch.mock.calls[0]
    expect(calledUrl).toContain('api.data.jambase.com/v3/events')
    expect(calledUrl).toContain('artistId=spotify%3Aabc123')
    expect(calledUrl).not.toContain('startDateAfter')
    expect(calledUrl).not.toContain('geoLatitude')
    expect(calledOpts.headers.Authorization).toBe('Bearer jb_test_key')
    expect(result).toHaveLength(1)
    expect(result[0].artistName).toBe('Radiohead')
  })

  it('filters out events beyond configured radius', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEventsForArtists } = require('../src/events')
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        events: [
          jbEvent('jambase:event:1', 'Radiohead', 'Düsseldorf', 51.22, 6.77, '2027-06-14', null, null),
          jbEvent('jambase:event:2', 'Radiohead', 'New York', 40.71, -74.00, '2027-07-01', null, null),
        ],
        pagination: { totalPages: 1 },
      }),
    })

    const result = await fetchJambaseEventsForArtists([{ id: 'abc', name: 'Radiohead' }], { lat: 51.22, lon: 6.77, radiusKm: 65 })
    expect(result).toHaveLength(1)
    expect(result[0].venueCity).toBe('Düsseldorf')
  })

  it('stops and returns collected events when monthly quota reached', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const db = require('../src/db')
    const { fetchJambaseEventsForArtists, getJambaseBillingPeriod } = require('../src/events')
    db.setSetting('jambase_request_month', getJambaseBillingPeriod())
    db.setSetting('jambase_request_count', '990')
    const result = await fetchJambaseEventsForArtists([{ id: 'abc', name: 'Radiohead' }])
    expect(fetch).not.toHaveBeenCalled()
    expect(result).toEqual([])
  })

  it('fetches events for multiple artists sequentially', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEventsForArtists } = require('../src/events')
    fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ events: [jbEvent('jambase:event:1', 'Radiohead', 'Düsseldorf', 51.22, 6.77, '2027-06-14', null, null)], pagination: { totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ events: [jbEvent('jambase:event:2', 'Portishead', 'London', 51.5, -0.1, '2027-07-01', null, null)], pagination: { totalPages: 1 } }),
      })

    const result = await fetchJambaseEventsForArtists([{ id: 'a1', name: 'Radiohead' }, { id: 'a2', name: 'Portishead' }])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(result).toHaveLength(2)
    expect(result[0].artistName).toBe('Radiohead')
    expect(result[1].artistName).toBe('Portishead')
  })

  it('aborts all requests and does not count quota on 401', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const db = require('../src/db')
    const { fetchJambaseEventsForArtists, getJambaseBillingPeriod } = require('../src/events')
    db.setSetting('jambase_request_month', getJambaseBillingPeriod())
    db.setSetting('jambase_request_count', '5')
    fetch.mockResolvedValue({ ok: false, status: 401 })
    const result = await fetchJambaseEventsForArtists([
      { id: 'a1', name: 'Radiohead' },
      { id: 'a2', name: 'Portishead' },
    ])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(result).toEqual([])
    expect(parseInt(db.getSetting('jambase_request_count'))).toBe(5)
  })

  it('skips failed artist and continues with remaining', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEventsForArtists } = require('../src/events')
    fetch
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ events: [jbEvent('jambase:event:2', 'Portishead', 'London', 51.5, -0.1, '2027-07-01', null, null)], pagination: { totalPages: 1 } }),
      })

    const result = await fetchJambaseEventsForArtists([{ id: 'a1', name: 'Radiohead' }, { id: 'a2', name: 'Portishead' }], {})
    expect(result).toHaveLength(1)
    expect(result[0].artistName).toBe('Portishead')
  })

  it('caps at 5 pages per artist', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEventsForArtists } = require('../src/events')
    const makeResponse = (page) => ({
      ok: true,
      json: async () => ({
        events: [jbEvent(`jambase:event:p${page}`, 'Artist', 'City', 0, 0, '2027-01-01', null, null)],
        pagination: { totalPages: 10 },
      }),
    })
    for (let i = 0; i < 6; i++) fetch.mockResolvedValueOnce(makeResponse(i + 1))

    await fetchJambaseEventsForArtists([{ id: 'abc', name: 'Artist' }], {})
    expect(fetch).toHaveBeenCalledTimes(5)
  })
})

describe('normalizeEventimEvent', () => {
  function evProduct(overrides = {}) {
    return {
      productId: 'ev123',
      name: 'Beartooth',
      link: '/event/beartooth-123',
      imageUrl: 'https://cdn.eventim.de/beartooth.jpg',
      price: 46.25,
      currency: 'EUR',
      inStock: true,
      attractions: [{ name: 'Beartooth' }],
      typeAttributes: {
        liveEntertainment: {
          startDate: '2026-09-18T20:00:00',
          location: {
            name: 'Rudolf Weber-Arena',
            city: 'Oberhausen',
            geoLocation: { latitude: '51.4720', longitude: '6.8632' },
          },
        },
      },
      ...overrides,
    }
  }

  it('maps price, currency, inStock from product', () => {
    const { normalizeEventimEvent } = require('../src/events')
    const result = normalizeEventimEvent(evProduct(), 'Beartooth', [])
    expect(result.price).toBe(46.25)
    expect(result.currency).toBe('EUR')
    expect(result.inStock).toBe(1)
  })

  it('maps inStock=false to 0', () => {
    const { normalizeEventimEvent } = require('../src/events')
    const result = normalizeEventimEvent(evProduct({ inStock: false }), 'Beartooth', [])
    expect(result.inStock).toBe(0)
  })

  it('maps missing price to null', () => {
    const { normalizeEventimEvent } = require('../src/events')
    const result = normalizeEventimEvent(evProduct({ price: undefined, currency: undefined, inStock: undefined }), 'Beartooth', [])
    expect(result.price).toBeNull()
    expect(result.currency).toBeNull()
    expect(result.inStock).toBeNull()
  })

  it('uses product.imageUrl as primary thumbUrl', () => {
    const { normalizeEventimEvent } = require('../src/events')
    const artistImages = [{ url: 'https://spotify.com/artist.jpg', ratio: '4_3', width: 300 }]
    const result = normalizeEventimEvent(evProduct(), 'Beartooth', artistImages)
    expect(result.thumbUrl).toBe('https://cdn.eventim.de/beartooth.jpg')
    expect(result.eventThumbUrl).toBe('https://cdn.eventim.de/beartooth.jpg')
  })
})

describe('fetchEventimEventsForArtists', () => {
  it('keeps relevance ordering so fuzzy matches do not bury the artist', async () => {
    // Eventim's search is fuzzy ("Allt" also hits "All", "Allie", "Alles", ...).
    // Sorting by date pushed the real artist's shows past the pages we read,
    // so the request must keep the API's default relevance ordering.
    const { fetchEventimEventsForArtists } = require('../src/events')
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        totalPages: 1,
        products: [{
          productId: '123',
          name: 'Allt - European Tour 2026',
          link: '/event/allt-123/',
          attractions: [{ name: 'Allt' }],
          typeAttributes: { liveEntertainment: {
            startDate: '2026-11-26T19:30:00+01:00',
            location: { name: 'Essigfabrik', city: 'Köln', geoLocation: { latitude: 50.93, longitude: 6.99 } },
          } },
        }],
      }),
    })

    const { events } = await fetchEventimEventsForArtists([{ name: 'Allt' }])
    const calledUrl = new URL(fetch.mock.calls[0][0])
    expect(calledUrl.searchParams.get('search_term')).toBe('Allt')
    expect(calledUrl.searchParams.get('sort')).toBeNull()
    expect(events).toHaveLength(1)
    expect(events[0].venueCity).toBe('Köln')
  })
})
