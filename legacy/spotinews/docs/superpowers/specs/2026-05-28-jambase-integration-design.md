# Jambase Integration Design

**Date:** 2026-05-28  
**Status:** Approved

## Problem

Ticketmaster has poor European concert coverage. Many EU shows are sold exclusively through Eventim and other regional promoters. Jambase aggregates from 50+ sources including Eventim, giving better coverage for EU artists.

Jambase free tier has a 1,000 request/day quota. The existing single cron triggers both releases and events sync together, making it impossible to control events sync frequency independently.

## Goal

1. Add Jambase as a second events source alongside Ticketmaster.
2. Split the single sync cron into two independent crons: releases and events.
3. Events sync frequency configurable in Settings UI (dropdown presets), stored in DB.

## Scope

**Backend:**
- New fetch+filter functions in `src/events.js` for Jambase
- `src/sync.js`: split `runSync` into `runReleaseSync` and `runEventsSync`
- `src/server.js`: two cron jobs — release cron (existing `CRON_SCHEDULE` env) + events cron (DB-configurable interval)
- `GET/POST /api/settings`: add `eventsSyncIntervalHours`
- Add `JAMBASE_API_KEY` to env config

**Frontend:**
- `Settings.jsx`: add "Events Sync Frequency" dropdown (6h / 12h / 24h / 48h)

**No DB schema changes** (uses existing `settings` key-value table).

---

## Architecture

### `src/events.js` additions

Two new exported functions:

**`fetchJambaseEvents(lat, lon, radiusKm)`**
- Calls `GET https://www.jambase.com/jb-api/v1/events`
- Params: `apikey` (from `JAMBASE_API_KEY` env), `geoCityLatitude`, `geoCityLongitude`, `geoRadiusMiles` (km × 0.621371), `page[size]=200`, `page[number]=N`
- Paginates up to 5 pages
- Returns raw Jambase event array
- Returns `[]` if `JAMBASE_API_KEY` not set

**`filterJambaseByFollowedArtists(rawEvents, artistNames)`**
- Matches `event.performer[].name` against followed artist names (case-insensitive)
- Normalizes to same shape as Ticketmaster output:
  ```
  { id: "jb_<identifier>", artistName, venueName, venueCity,
    venueLat, venueLon, datetime, ticketUrl, eventUrl, thumbUrl }
  ```
- `id` prefixed with `jb_` to avoid collision with Ticketmaster IDs
- `ticketUrl`: first entry in `event.offers[].url` where `category === "Tickets"`, else `null`
- `eventUrl`: `event.url` (Jambase show page)
- `thumbUrl`: from `event.performer[].image[].url` (smallest image, same `pickThumbUrl` logic)
- `datetime`: `event.startDate + "T" + (event.startTime || "20:00:00")`

> **Note:** Exact Jambase response field paths (`performer`, `startDate`, `startTime`, `offers`, `location.geo`) must be verified against a real API response during implementation. Field names above are based on Jambase's Schema.org-style format but should be confirmed before mapping.

---

### `src/sync.js` — split into two exported functions

**`runReleaseSync()`** — existing `runSync` logic minus events:
- Fetch followed artists from Spotify
- Sync new album releases, send notifications
- Write `last_checked` to DB
- Does NOT call `syncEvents`

**`runEventsSync()`** — new top-level function:
- Fetch followed artists from Spotify
- Call `syncEvents(artists)` (see below)
- Write `last_events_sync` to DB

**`syncEvents(artists)`** — updated logic:
```
1. Guard: skip if neither TICKETMASTER_API_KEY nor JAMBASE_API_KEY set
2. Run in parallel:
   Promise.allSettled([fetchNearbyEvents(...), fetchJambaseEvents(...)])
3. For each settled result: if rejected, log, use empty array
4. Filter each raw list by followed artist names (Ticketmaster: filterByFollowedArtists, Jambase: filterJambaseByFollowedArtists)
5. Combine both filtered lists
6. Deduplicate:
   - Map keyed by `${artistName.toLowerCase()}_${datetime.slice(0, 10)}`
   - For each event in [ticketmaster..., jambase...] order:
     if key absent → add; if present and existing lacks ticketUrl but new has one → replace; else keep existing
7. Upsert deduplicated list
8. Notify unnotified events (unchanged)
```

**`runSync()`** kept as a convenience wrapper that calls both `runReleaseSync()` and `runEventsSync()` — used by the manual "Sync now" button in Settings.

---

### `src/server.js` — two cron jobs

```javascript
// Release cron — unchanged, driven by CRON_SCHEDULE env var
cron.schedule(process.env.CRON_SCHEDULE || '0 8 * * *', runReleaseSync)

// Events cron — driven by DB setting, rescheduled on settings change
const INTERVAL_TO_CRON = { 6: '0 */6 * * *', 12: '0 */12 * * *', 24: '0 0 * * *', 48: '0 0 */2 * *' }
let eventsTask = null

function scheduleEventsCron(intervalHours) {
  if (eventsTask) eventsTask.stop()
  const expr = INTERVAL_TO_CRON[intervalHours] || '0 0 * * *'
  eventsTask = cron.schedule(expr, runEventsSync)
}

// Called at startup and when POST /api/settings changes events_sync_interval_hours
scheduleEventsCron(Number(db.getSetting('events_sync_interval_hours') || 24))
```

When `POST /api/settings` receives `eventsSyncIntervalHours`: save to DB, call `scheduleEventsCron(n)`.

---

### `GET /api/settings` — new field

Returns `eventsSyncIntervalHours` (number, default 24).

### `POST /api/settings` — new field

Accepts `eventsSyncIntervalHours` (6 | 12 | 24 | 48). Saves as `events_sync_interval_hours` in DB. Triggers `scheduleEventsCron`.

---

### `client/src/pages/Settings.jsx` — Events Sync Frequency section

New section between "Events Location" and "Push Notifications":

```
Events Sync Frequency
How often to check for new concerts. Jambase free tier: 1,000 req/day.
[Dropdown: Every 6 hours / Every 12 hours / Every 24 hours (default) / Every 48 hours]
[Save button]
```

State: `eventsSyncIntervalHours` (number). Loaded from `GET /api/settings`. Saved via `POST /api/settings`.

---

### Config

`.env.example`:
```
JAMBASE_API_KEY=your_jambase_api_key
```

`docker-compose.yml`:
```yaml
- JAMBASE_API_KEY=${JAMBASE_API_KEY:-}
```

---

## Error Handling

- Either source failing does not abort sync — `Promise.allSettled` used
- Non-2xx Jambase response: throw inside `fetchJambaseEvents`, caught by `allSettled`, logged, empty array used
- Missing API key: return `[]` immediately, no request made
- Invalid `eventsSyncIntervalHours` value in POST: default to 24

---

## Testing

- Unit test `filterJambaseByFollowedArtists`: normalization, `jb_` prefix, case-insensitive match, missing fields default gracefully
- Unit test deduplication: TM-only kept, Jambase-only kept, duplicate prefers TM, duplicate prefers whichever has `ticketUrl`
- Unit test `fetchJambaseEvents`: mock fetch, assert km→miles conversion, pagination stops at 5 pages
- Unit test `scheduleEventsCron`: correct cron expression for each valid interval

---

## Out of Scope

- Settings UI for Jambase API key (env-only, same as Ticketmaster)
- Merging ticket links from both sources into one card
