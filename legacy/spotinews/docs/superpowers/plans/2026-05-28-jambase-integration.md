# Jambase Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Jambase as a second concert data source alongside Ticketmaster, with a separate configurable events sync schedule to manage the 1,000 req/day quota.

**Architecture:** New `fetchJambaseEvents` + `filterJambaseByFollowedArtists` + `deduplicateEvents` functions added to `src/events.js`. `syncEvents` in `src/sync.js` runs both sources in parallel via `Promise.allSettled`, deduplicates by artist+date, and upserts the merged list. `runSync` is split into `runReleaseSync` and `runEventsSync` with separate cron schedules in `src/scheduler.js`; the events cron interval is stored in DB and reconfigurable from a new Settings UI dropdown without restart.

**Tech Stack:** Node.js, better-sqlite3, node-cron, Express, React/MUI v5, vitest

---

## File Map

| File | Change |
|---|---|
| `src/events.js` | Add `fetchJambaseEvents`, `filterJambaseByFollowedArtists`, `deduplicateEvents` |
| `src/sync.js` | Update `syncEvents` (dual-source + dedup); add `runReleaseSync`, `runEventsSync`; keep `runSync` as wrapper |
| `src/scheduler.js` | Add `scheduleEventsCron(intervalHours)`, update `startScheduler` to release-only |
| `src/server.js` | Add `eventsSyncIntervalHours` to GET/POST settings; call `scheduleEventsCron` on change |
| `client/src/pages/Settings.jsx` | Add Events Sync Frequency dropdown |
| `.env.example` | Add `JAMBASE_API_KEY` |
| `docker-compose.yml` | Add `JAMBASE_API_KEY` |
| `tests/events.test.js` | Add Jambase + dedup tests |
| `tests/sync.test.js` | Add `runEventsSync` tests; update events guard test |

---

## Task 1: Jambase functions in `src/events.js`

**Files:**
- Modify: `src/events.js`
- Test: `tests/events.test.js`

### Background

Jambase API v1 endpoint: `https://www.jambase.com/jb-api/v1/events`

Query params: `apikey`, `geoCityLatitude`, `geoCityLongitude`, `geoRadiusMiles` (note: **miles**, not km — multiply km × 0.621371), `page[size]=200`, `page[number]=N`

Response shape:
```json
{
  "success": true,
  "events": [
    {
      "identifier": "jambase:event:abc123",
      "startDate": "2025-06-15",
      "startTime": "20:00:00",
      "performer": [
        { "name": "Radiohead", "image": [{ "url": "https://img/...", "width": 300 }] }
      ],
      "location": {
        "name": "Venue Name",
        "address": { "addressLocality": "Düsseldorf" },
        "geo": { "latitude": 51.2217, "longitude": 6.7762 }
      },
      "offers": [{ "name": "Tickets", "url": "https://eventim.de/...", "category": "Tickets" }],
      "url": "https://www.jambase.com/show/..."
    }
  ],
  "pagination": { "page": 0, "perPage": 200, "total": 5, "totalPages": 1 }
}
```

> **Important:** During implementation, make a real API call (or check Jambase docs) to verify these field names. The spec flags them as "Schema.org-style, confirm before mapping." If the response differs from the above, adjust the mapping in `filterJambaseByFollowedArtists` accordingly.

- [ ] **Step 1: Write failing tests for `filterJambaseByFollowedArtists`**

Add to the end of `tests/events.test.js`:

```javascript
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

describe('filterJambaseByFollowedArtists', () => {
  it('normalizes and keeps events matching followed artists (case-insensitive)', () => {
    const { filterJambaseByFollowedArtists } = require('../src/events')
    const raw = [
      jbEvent('jambase:event:1', 'Radiohead', 'Düsseldorf', 51.22, 6.77, '2027-06-14', '20:00:00', 'https://eventim.de/1'),
      jbEvent('jambase:event:2', 'Unknown Band', 'Berlin', 52.5, 13.4, '2027-07-01', null, null),
    ]
    const result = filterJambaseByFollowedArtists(raw, ['radiohead', 'Portishead'])
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('jb_jambase:event:1')
    expect(result[0].artistName).toBe('Radiohead')
    expect(result[0].venueCity).toBe('Düsseldorf')
    expect(result[0].ticketUrl).toBe('https://eventim.de/1')
    expect(result[0].eventUrl).toBe('https://www.jambase.com/show/jambase:event:1')
    expect(result[0].datetime).toBe('2027-06-14T20:00:00')
  })

  it('defaults missing startTime to 20:00:00', () => {
    const { filterJambaseByFollowedArtists } = require('../src/events')
    const raw = [jbEvent('jambase:event:3', 'Portishead', 'London', 51.5, -0.1, '2027-08-01', null, null)]
    const result = filterJambaseByFollowedArtists(raw, ['Portishead'])
    expect(result[0].datetime).toBe('2027-08-01T20:00:00')
  })

  it('returns empty array when no matches', () => {
    const { filterJambaseByFollowedArtists } = require('../src/events')
    const raw = [jbEvent('jambase:event:4', 'Not Followed', 'City', 0, 0, '2027-01-01', null, null)]
    expect(filterJambaseByFollowedArtists(raw, ['Radiohead'])).toHaveLength(0)
  })

  it('returns empty array for empty input', () => {
    const { filterJambaseByFollowedArtists } = require('../src/events')
    expect(filterJambaseByFollowedArtists([], ['Radiohead'])).toEqual([])
  })

  it('handles missing performer name gracefully', () => {
    const { filterJambaseByFollowedArtists } = require('../src/events')
    const raw = [{ identifier: 'jambase:event:5', startDate: '2027-01-01', performer: [{}], location: { address: {}, geo: {} }, offers: [], url: '' }]
    expect(filterJambaseByFollowedArtists(raw, ['Radiohead'])).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Write failing tests for `fetchJambaseEvents`**

Add after the above block in `tests/events.test.js`:

```javascript
describe('fetchJambaseEvents', () => {
  it('returns empty array when JAMBASE_API_KEY not set', async () => {
    const { fetchJambaseEvents } = require('../src/events')
    const result = await fetchJambaseEvents(51.2217, 6.7762, 65)
    expect(result).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('converts km to miles and calls Jambase API', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEvents } = require('../src/events')
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        events: [jbEvent('jambase:event:1', 'Radiohead', 'Düsseldorf', 51.22, 6.77, '2027-06-14', '20:00:00', 'https://eventim.de/1')],
        pagination: { page: 0, perPage: 200, total: 1, totalPages: 1 },
      }),
    })

    const result = await fetchJambaseEvents(51.2217, 6.7762, 65)
    expect(fetch).toHaveBeenCalledTimes(1)
    const calledUrl = fetch.mock.calls[0][0]
    expect(calledUrl).toContain('geoCityLatitude=51.2217')
    expect(calledUrl).toContain('geoCityLongitude=6.7762')
    // 65 km * 0.621371 ≈ 40.39 miles
    expect(calledUrl).toMatch(/geoRadiusMiles=40\.3/)
    expect(result).toHaveLength(1)
    delete process.env.JAMBASE_API_KEY
  })

  it('paginates up to 5 pages', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEvents } = require('../src/events')
    const makeResponse = (page, total) => ({
      ok: true,
      json: async () => ({
        success: true,
        events: [jbEvent(`jambase:event:p${page}`, 'Artist', 'City', 0, 0, '2027-01-01', null, null)],
        pagination: { page, perPage: 1, total, totalPages: total },
      }),
    })
    for (let i = 0; i < 5; i++) fetch.mockResolvedValueOnce(makeResponse(i, 10))

    const result = await fetchJambaseEvents(51.2217, 6.7762, 65)
    expect(fetch).toHaveBeenCalledTimes(5)
    expect(result).toHaveLength(5)
    delete process.env.JAMBASE_API_KEY
  })

  it('throws on non-2xx response', async () => {
    process.env.JAMBASE_API_KEY = 'jb_test_key'
    const { fetchJambaseEvents } = require('../src/events')
    fetch.mockResolvedValueOnce({ ok: false, status: 429 })
    await expect(fetchJambaseEvents(51.2217, 6.7762, 65)).rejects.toThrow('Jambase request failed: 429')
    delete process.env.JAMBASE_API_KEY
  })
})
```

- [ ] **Step 3: Run tests to confirm they fail**

```
npm test -- --reporter=verbose 2>&1 | grep -E "FAIL|filterJambaseByFollowedArtists|fetchJambaseEvents"
```

Expected: tests fail with "filterJambaseByFollowedArtists is not a function" and "fetchJambaseEvents is not a function"

- [ ] **Step 4: Implement `filterJambaseByFollowedArtists` and `fetchJambaseEvents` in `src/events.js`**

Also add `deduplicateEvents` here (tested in Task 2, but defined now since it's a pure function that belongs in this module).

Add before `module.exports` in `src/events.js`:

```javascript
const JAMBASE_API = 'https://www.jambase.com/jb-api/v1/events'

function filterJambaseByFollowedArtists(rawEvents, artistNames) {
  const nameSet = new Set(artistNames.map(n => n.toLowerCase()))
  const results = []
  for (const event of rawEvents) {
    const performers = event.performer || []
    const match = performers.find(p => p.name && nameSet.has(p.name.toLowerCase()))
    if (!match) continue
    const loc = event.location || {}
    const geo = loc.geo || {}
    const addr = loc.address || {}
    const ticketOffer = (event.offers || []).find(o => o.category === 'Tickets' || o.name === 'Tickets')
    results.push({
      id: `jb_${event.identifier}`,
      artistName: match.name,
      venueName: loc.name || 'Unknown Venue',
      venueCity: addr.addressLocality || 'Unknown City',
      venueLat: parseFloat(geo.latitude) || 0,
      venueLon: parseFloat(geo.longitude) || 0,
      datetime: `${event.startDate}T${event.startTime || '20:00:00'}`,
      ticketUrl: ticketOffer?.url || null,
      eventUrl: event.url || '',
      thumbUrl: pickThumbUrl(match.image || []),
    })
  }
  return results
}

async function fetchJambaseEvents(lat, lon, radiusKm) {
  const apiKey = process.env.JAMBASE_API_KEY
  if (!apiKey) return []

  const radiusMiles = (radiusKm * 0.621371).toFixed(2)
  const allEvents = []
  let page = 0
  let totalPages = 1

  while (page < totalPages && page < 5) {
    const url = new URL(JAMBASE_API)
    url.searchParams.set('apikey', apiKey)
    url.searchParams.set('geoCityLatitude', String(lat))
    url.searchParams.set('geoCityLongitude', String(lon))
    url.searchParams.set('geoRadiusMiles', radiusMiles)
    url.searchParams.set('page[size]', '200')
    url.searchParams.set('page[number]', String(page))

    const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`Jambase request failed: ${res.status}`)

    const data = await res.json()
    totalPages = data.pagination?.totalPages || 1
    allEvents.push(...(data.events || []))
    page++
  }

  return allEvents
}

function deduplicateEvents(combined) {
  const seen = new Map()
  for (const event of combined) {
    const key = `${event.artistName.toLowerCase()}_${event.datetime.slice(0, 10)}`
    if (!seen.has(key)) {
      seen.set(key, event)
    } else if (!seen.get(key).ticketUrl && event.ticketUrl) {
      seen.set(key, event)
    }
  }
  return [...seen.values()]
}
```

Update `module.exports` at the bottom of `src/events.js`:

```javascript
module.exports = {
  fetchNearbyEvents, filterByFollowedArtists, pickThumbUrl, getConfiguredLocation,
  fetchJambaseEvents, filterJambaseByFollowedArtists, deduplicateEvents,
}
```

- [ ] **Step 5: Run tests to confirm they pass**

```
npm test -- --reporter=verbose 2>&1 | grep -E "PASS|FAIL|filterJambaseByFollowedArtists|fetchJambaseEvents"
```

Expected: all new tests PASS

- [ ] **Step 6: Run full test suite**

```
npm test
```

Expected: all tests pass (71 existing + new ones)

- [ ] **Step 7: Commit**

```
git add src/events.js tests/events.test.js
git commit -m "feat: add Jambase fetch/filter/dedup functions to events.js"
```

---

## Task 2: Update `syncEvents` for dual-source + deduplication

**Files:**
- Modify: `src/sync.js`
- Test: `tests/sync.test.js`

- [ ] **Step 1: Write failing tests for `deduplicateEvents`**

Add to `tests/events.test.js` after the `fetchJambaseEvents` describe block:

```javascript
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
```

- [ ] **Step 2: Run tests to confirm they pass (deduplicateEvents was implemented in Task 1)**

```
npm test -- --reporter=verbose 2>&1 | grep -E "PASS|FAIL|deduplicateEvents"
```

Expected: all PASS

- [ ] **Step 3: Write failing test for updated `syncEvents` guard condition**

The existing test `'skips event sync when TICKETMASTER_API_KEY not set'` tests with neither key set — it still passes with the new guard. Add a new test for the Jambase-only path:

Add inside `describe('runSync — events', ...)` in `tests/sync.test.js`:

```javascript
  it('runs event sync using only Jambase when TICKETMASTER_API_KEY absent', async () => {
    process.env.JAMBASE_API_KEY = 'jb_key'
    const { spotify } = getMocks()
    const eventsModule = require('../src/events')
    const future = new Date(Date.now() + 86400000).toISOString()

    eventsModule.fetchNearbyEvents = vi.fn()
    eventsModule.fetchJambaseEvents = vi.fn().mockResolvedValue([])
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.filterJambaseByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.2217, lon: 6.7762, radiusKm: 65 })

    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Radiohead' }])
    spotify.getArtistAlbums.mockResolvedValue([])

    await runSync()

    expect(eventsModule.fetchNearbyEvents).not.toHaveBeenCalled()
    expect(eventsModule.fetchJambaseEvents).toHaveBeenCalledWith(51.2217, 6.7762, 65)

    delete process.env.JAMBASE_API_KEY
  })
```

- [ ] **Step 4: Run to confirm new test fails**

```
npm test -- --reporter=verbose 2>&1 | grep -E "FAIL|runs event sync using only Jambase"
```

Expected: FAIL (fetchJambaseEvents not called yet in syncEvents)

- [ ] **Step 5: Update `syncEvents` in `src/sync.js`**

Replace the entire `syncEvents` function:

```javascript
async function syncEvents(artists) {
  if (!process.env.TICKETMASTER_API_KEY && !process.env.JAMBASE_API_KEY) {
    console.log('[sync] No event API keys set, skipping events sync')
    return
  }

  const { lat, lon, radiusKm } = events.getConfiguredLocation()
  console.log(`[sync] Fetching events within ${radiusKm}km of (${lat}, ${lon})`)

  const [tmResult, jbResult] = await Promise.allSettled([
    events.fetchNearbyEvents(lat, lon, radiusKm),
    events.fetchJambaseEvents(lat, lon, radiusKm),
  ])

  const tmRaw = tmResult.status === 'fulfilled'
    ? tmResult.value
    : (console.error('[sync] Ticketmaster fetch failed:', tmResult.reason.message), [])
  const jbRaw = jbResult.status === 'fulfilled'
    ? jbResult.value
    : (console.error('[sync] Jambase fetch failed:', jbResult.reason.message), [])

  const artistNames = artists.map(a => a.name)
  const tmFiltered = events.filterByFollowedArtists(tmRaw, artistNames)
  const jbFiltered = events.filterJambaseByFollowedArtists(jbRaw, artistNames)
  const deduped = events.deduplicateEvents([...tmFiltered, ...jbFiltered])
  console.log(`[sync] ${deduped.length} events after dedup (TM: ${tmFiltered.length}, JB: ${jbFiltered.length})`)

  for (const event of deduped) {
    db.upsertEvent(event)
  }

  const unnotified = db.getUnnotifiedEvents()
  console.log(`[sync] Notifying ${unnotified.length} new events`)
  for (const event of unnotified) {
    await notifications.sendEventWebPush(event)
    await notifications.sendEventNtfy(event)
    db.markEventNotified(event.id)
  }
}
```

- [ ] **Step 6: Run full test suite**

```
npm test
```

Expected: all tests pass

- [ ] **Step 7: Commit**

```
git add src/sync.js tests/sync.test.js tests/events.test.js
git commit -m "feat: syncEvents runs Ticketmaster + Jambase in parallel with dedup"
```

---

## Task 3: Split `runSync` into `runReleaseSync` + `runEventsSync`

**Files:**
- Modify: `src/sync.js`
- Test: `tests/sync.test.js`

- [ ] **Step 1: Write failing tests for `runEventsSync`**

Add a new describe block to `tests/sync.test.js`:

```javascript
describe('runEventsSync', () => {
  it('fetches artists, calls syncEvents, and writes last_events_sync', async () => {
    const { spotify } = getMocks()
    const eventsModule = require('../src/events')
    eventsModule.fetchNearbyEvents = vi.fn().mockResolvedValue([])
    eventsModule.fetchJambaseEvents = vi.fn().mockResolvedValue([])
    eventsModule.filterByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.filterJambaseByFollowedArtists = vi.fn().mockReturnValue([])
    eventsModule.deduplicateEvents = vi.fn().mockReturnValue([])
    eventsModule.getConfiguredLocation = vi.fn().mockReturnValue({ lat: 51.2217, lon: 6.7762, radiusKm: 65 })

    const db = require('../src/db')
    const { runEventsSync } = require('../src/sync')

    process.env.TICKETMASTER_API_KEY = 'tm_key'
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Radiohead' }])

    const before = Date.now()
    await runEventsSync()
    const after = Date.now()

    expect(eventsModule.fetchNearbyEvents).toHaveBeenCalledWith(51.2217, 6.7762, 65)
    const lastEventSync = parseInt(db.getSetting('last_events_sync'))
    expect(lastEventSync).toBeGreaterThanOrEqual(before)
    expect(lastEventSync).toBeLessThanOrEqual(after)

    delete process.env.TICKETMASTER_API_KEY
  })

  it('does not crash when getFollowedArtists fails', async () => {
    const { spotify } = getMocks()
    const { runEventsSync } = require('../src/sync')
    spotify.getFollowedArtists.mockRejectedValue(new Error('Network error'))
    await expect(runEventsSync()).resolves.not.toThrow()
  })
})
```

- [ ] **Step 2: Run to confirm new tests fail**

```
npm test -- --reporter=verbose 2>&1 | grep -E "FAIL|runEventsSync"
```

Expected: FAIL ("runEventsSync is not a function")

- [ ] **Step 3: Update `src/sync.js`**

Replace the `runSync` function with three functions. The full replacement:

```javascript
async function runReleaseSync() {
  console.log('[sync] Starting release sync...')
  let artists
  try {
    artists = await spotify.getFollowedArtists()
  } catch (err) {
    console.error('[sync] Failed to fetch followed artists:', err.message)
    return
  }
  console.log(`[sync] ${artists.length} followed artists`)

  const since = getLookbackDate()

  for (const artist of artists) {
    try {
      const albums = await spotify.getArtistAlbums(artist.id, since)
      for (const album of albums) {
        db.insertRelease({ ...album, artistId: artist.id, artistName: artist.name })
      }
    } catch (err) {
      if (err.status === 429) {
        console.error('[sync] Rate limited, aborting run')
        return
      }
      console.error(`[sync] Error for ${artist.name}:`, err.message)
    }
    await sleep(100)
  }

  const unnotified = db.getUnnotifiedReleases()
  console.log(`[sync] Notifying ${unnotified.length} new releases`)

  for (const release of unnotified) {
    await notifications.sendWebPush(release)
    await notifications.sendNtfy(release)
    db.markNotified(release.id)
  }

  db.setSetting('last_checked', String(Date.now()))
  console.log('[sync] Release sync done')
}

async function runEventsSync() {
  console.log('[sync] Starting events sync...')
  let artists
  try {
    artists = await spotify.getFollowedArtists()
  } catch (err) {
    console.error('[sync] Failed to fetch followed artists for events:', err.message)
    return
  }

  await syncEvents(artists)

  db.setSetting('last_events_sync', String(Date.now()))
  console.log('[sync] Events sync done')
}

async function runSync() {
  await runReleaseSync()
  await runEventsSync()
}
```

Update the exports line:

```javascript
module.exports = { runSync, runReleaseSync, runEventsSync, getLookbackDate, syncEvents }
```

- [ ] **Step 4: Run full test suite**

```
npm test
```

Expected: all tests pass

- [ ] **Step 5: Commit**

```
git add src/sync.js tests/sync.test.js
git commit -m "feat: split runSync into runReleaseSync + runEventsSync"
```

---

## Task 4: Split scheduler into two crons

**Files:**
- Modify: `src/scheduler.js`

- [ ] **Step 1: Replace `src/scheduler.js`**

```javascript
const cron = require('node-cron')
const { runReleaseSync, runEventsSync } = require('./sync')

const INTERVAL_TO_CRON = {
  6: '0 */6 * * *',
  12: '0 */12 * * *',
  24: '0 0 * * *',
  48: '0 0 */2 * *',
}

let eventsTask = null

function startScheduler() {
  const schedule = process.env.CRON_SCHEDULE || '0 8 * * *'
  console.log(`[scheduler] Releases cron: ${schedule}`)
  cron.schedule(schedule, () => {
    runReleaseSync().catch(err => console.error('[scheduler] Release sync error:', err.message))
  })
}

function scheduleEventsCron(intervalHours) {
  if (eventsTask) eventsTask.stop()
  const expr = INTERVAL_TO_CRON[Number(intervalHours)] || '0 0 * * *'
  console.log(`[scheduler] Events cron: ${expr} (every ${intervalHours}h)`)
  eventsTask = cron.schedule(expr, () => {
    runEventsSync().catch(err => console.error('[scheduler] Events sync error:', err.message))
  })
}

module.exports = { startScheduler, scheduleEventsCron }
```

- [ ] **Step 2: Run full test suite (no scheduler unit tests — covered by integration)**

```
npm test
```

Expected: all tests pass

- [ ] **Step 3: Commit**

```
git add src/scheduler.js
git commit -m "feat: split scheduler into release cron + configurable events cron"
```

---

## Task 5: Server settings — `eventsSyncIntervalHours` + cron reschedule

**Files:**
- Modify: `src/server.js`
- Test: `tests/server.test.js`

- [ ] **Step 1: Update the scheduler mock at the top of `tests/server.test.js`**

The file starts with:
```javascript
vi.mock('../src/scheduler', () => ({ startScheduler: vi.fn() }))
```

Replace with:
```javascript
vi.mock('../src/scheduler', () => ({ startScheduler: vi.fn(), scheduleEventsCron: vi.fn() }))
```

This is required because `server.js` will import and call `scheduleEventsCron` when `POST /api/settings` receives `eventsSyncIntervalHours`.

- [ ] **Step 2: Add tests for `eventsSyncIntervalHours` in `GET /api/settings` and `POST /api/settings`**

In `tests/server.test.js`, add two new describe blocks after the last existing `POST /api/settings — events location` block:

```javascript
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
    const { scheduleEventsCron } = require('../src/scheduler')
    const app = require('../src/server')
    const res = await request(app).post('/api/settings').send({ eventsSyncIntervalHours: 12 })
    expect(res.status).toBe(200)
    const get = await request(app).get('/api/settings')
    expect(get.body.eventsSyncIntervalHours).toBe(12)
    expect(scheduleEventsCron).toHaveBeenCalledWith(12)
  })

  it('defaults to 24 for invalid interval values', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    await request(app).post('/api/settings').send({ eventsSyncIntervalHours: 99 })
    expect(db.getSetting('events_sync_interval_hours')).toBe('24')
  })
})
```

- [ ] **Step 3: Run to confirm new tests fail**

```
npm test -- --reporter=verbose 2>&1 | grep -E "FAIL|eventsSyncIntervalHours"
```

Expected: FAIL

- [ ] **Step 4: Update `src/server.js`**

Change the import at the top from:
```javascript
const { startScheduler } = require('./scheduler')
```
to:
```javascript
const { startScheduler, scheduleEventsCron } = require('./scheduler')
```

Update `GET /api/settings` — replace the entire handler:
```javascript
app.get('/api/settings', (req, res) => {
  res.json({
    ntfyUrl: db.getSetting('ntfy_url') || process.env.NTFY_URL || '',
    ntfyTopic: db.getSetting('ntfy_topic') || process.env.NTFY_TOPIC || '',
    vapidPublicKey: db.getSetting('vapid_public_key') || '',
    lastChecked: db.getSetting('last_checked'),
    eventsLat: db.getSetting('events_lat') || process.env.EVENTS_LAT || '51.2217',
    eventsLon: db.getSetting('events_lon') || process.env.EVENTS_LON || '6.7762',
    eventsRadiusKm: db.getSetting('events_radius_km') || process.env.EVENTS_RADIUS_KM || '65',
    eventsSyncIntervalHours: Number(db.getSetting('events_sync_interval_hours') || 24),
  })
})
```

Update `POST /api/settings` — replace the entire handler:
```javascript
app.post('/api/settings', (req, res) => {
  const { ntfyUrl, ntfyTopic, eventsLat, eventsLon, eventsRadiusKm, eventsSyncIntervalHours } = req.body
  if (ntfyUrl !== undefined) db.setSetting('ntfy_url', ntfyUrl)
  if (ntfyTopic !== undefined) db.setSetting('ntfy_topic', ntfyTopic)
  if (eventsLat !== undefined) db.setSetting('events_lat', eventsLat)
  if (eventsLon !== undefined) db.setSetting('events_lon', eventsLon)
  if (eventsRadiusKm !== undefined) db.setSetting('events_radius_km', eventsRadiusKm)
  if (eventsSyncIntervalHours !== undefined) {
    const valid = [6, 12, 24, 48]
    const hours = valid.includes(Number(eventsSyncIntervalHours)) ? Number(eventsSyncIntervalHours) : 24
    db.setSetting('events_sync_interval_hours', String(hours))
    scheduleEventsCron(hours)
  }
  res.json({ message: 'Settings saved' })
})
```

Update `if (require.main === module)` block — add `scheduleEventsCron` call after `startScheduler()`:
```javascript
if (require.main === module) {
  initVapid()
  startScheduler()
  scheduleEventsCron(Number(db.getSetting('events_sync_interval_hours') || 24))
  app.listen(PORT, HOST, () => {
    console.log(`[server] SpotiNews listening on http://${HOST}:${PORT}`)
    console.log(`[server] Register Spotify redirect URI: http://<your-pi-ip>:${PORT}/auth/callback`)
  })
}
```

- [ ] **Step 5: Run full test suite**

```
npm test
```

Expected: all tests pass

- [ ] **Step 6: Commit**

```
git add src/server.js tests/server.test.js
git commit -m "feat: add eventsSyncIntervalHours to settings API; reschedule events cron on save"
```

---

## Task 6: Settings UI — Events Sync Frequency dropdown

**Files:**
- Modify: `client/src/pages/Settings.jsx`

- [ ] **Step 1: Add `Select` and `MenuItem` to MUI imports**

In `client/src/pages/Settings.jsx`, find the import line:
```javascript
import {
  Box, Typography, TextField, Button, AppBar, Toolbar, IconButton,
  Divider, Alert, CircularProgress, Snackbar,
} from '@mui/material'
```

Replace with:
```javascript
import {
  Box, Typography, TextField, Button, AppBar, Toolbar, IconButton,
  Divider, Alert, CircularProgress, Snackbar, Select, MenuItem, FormControl, InputLabel,
} from '@mui/material'
```

- [ ] **Step 2: Add state for `eventsSyncIntervalHours`**

After the `eventsRadiusKm` state line:
```javascript
const [eventsRadiusKm, setEventsRadiusKm] = useState('')
```

Add:
```javascript
const [eventsSyncIntervalHours, setEventsSyncIntervalHours] = useState(24)
```

- [ ] **Step 3: Load `eventsSyncIntervalHours` from API in `useEffect`**

In the `useEffect` fetch block, after `setEventsRadiusKm(data.eventsRadiusKm || '65')`, add:
```javascript
setEventsSyncIntervalHours(data.eventsSyncIntervalHours || 24)
```

- [ ] **Step 4: Add save handler for events sync interval**

After `handleSaveLocation`, add:
```javascript
const handleSaveEventsSyncInterval = async () => {
  await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventsSyncIntervalHours }),
  })
  showToast('success', 'Events sync frequency saved')
}
```

- [ ] **Step 5: Add the UI section**

In the JSX, after the closing `</Box>` of the "Events Location" section (before the `<Divider />` that precedes "Push Notifications"), add a new `<Divider />` and section:

```jsx
<Divider />

<Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
  <Typography variant="subtitle1" fontWeight="bold">Events Sync Frequency</Typography>
  <Typography variant="body2" color="text.secondary">
    How often to check for new concerts. Jambase free tier: 1,000 req/day.
  </Typography>
  <FormControl size="small" sx={{ maxWidth: 200 }}>
    <InputLabel>Sync every</InputLabel>
    <Select
      value={eventsSyncIntervalHours}
      label="Sync every"
      onChange={e => setEventsSyncIntervalHours(Number(e.target.value))}
    >
      <MenuItem value={6}>Every 6 hours</MenuItem>
      <MenuItem value={12}>Every 12 hours</MenuItem>
      <MenuItem value={24}>Every 24 hours</MenuItem>
      <MenuItem value={48}>Every 48 hours</MenuItem>
    </Select>
  </FormControl>
  <Button variant="contained" onClick={handleSaveEventsSyncInterval} sx={{ alignSelf: 'flex-start' }}>Save</Button>
</Box>
```

- [ ] **Step 6: Build client to verify no errors**

```
cd client && npm run build 2>&1 | tail -5
```

Expected: `✓ built in ...` with no errors

- [ ] **Step 7: Commit**

```
git add client/src/pages/Settings.jsx
git commit -m "feat: add Events Sync Frequency dropdown to Settings UI"
```

---

## Task 7: Env config + final build + tag

**Files:**
- Modify: `.env.example`
- Modify: `docker-compose.yml`

- [ ] **Step 1: Add `JAMBASE_API_KEY` to `.env.example`**

After the `TICKETMASTER_API_KEY` line, add:
```
JAMBASE_API_KEY=your_jambase_api_key
```

- [ ] **Step 2: Add `JAMBASE_API_KEY` to `docker-compose.yml`**

After the `TICKETMASTER_API_KEY` line, add:
```yaml
- JAMBASE_API_KEY=${JAMBASE_API_KEY:-}
```

- [ ] **Step 3: Run full test suite one final time**

```
npm test
```

Expected: all tests pass

- [ ] **Step 4: Build client**

```
cd client && npm run build
```

Expected: clean build, no errors

- [ ] **Step 5: Commit, tag, push**

```
git add .env.example docker-compose.yml
git commit -m "chore: add JAMBASE_API_KEY to env config"
git push
git tag v1.2.0
git push origin v1.2.0
```
