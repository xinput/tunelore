# Events Feature Design

**Date:** 2026-05-27
**Status:** Approved

## Overview

Add an Events tab to SpotiNews showing upcoming concerts for followed Spotify artists within a configurable radius of the user's location. Uses the Ticketmaster Discovery API for event data. Events are synced daily, cached in SQLite, and trigger push + ntfy notifications when newly discovered events are found.

## Decisions

| Question | Decision |
|---|---|
| Events API | Ticketmaster Discovery API (free tier, public registration, native geo-radius) |
| Sync strategy | One paginated API call for all music events near location, filter by followed artist names — not per-artist calls |
| Navigation | Top tabs in AppBar: Releases \| Events |
| Sync schedule | Daily with releases (existing cron) |
| Location config | Configurable in Settings UI + env var defaults |
| Card image | Ticketmaster attraction image (smallest available, from event response) |
| Notifications | Yes — push + ntfy on new events, same as releases |

## Architecture

### Backend

#### `src/events.js` (new)
Ticketmaster API client, artist filter, and location config.

- `fetchNearbyEvents(lat, lon, radiusKm)` — calls Ticketmaster Discovery API:
  `GET https://app.ticketmaster.com/discovery/v2/events.json?apikey=…&latlong={lat},{lon}&radius={km}&unit=km&classificationName=music&size=200&sort=date,asc`
  Paginates up to 5 pages (1000 events). Returns raw Ticketmaster event objects.
  Returns `[]` if `TICKETMASTER_API_KEY` not set. Throws on API errors.
- `filterByFollowedArtists(rawEvents, artistNames)` — filters Ticketmaster events by checking `event._embedded.attractions[].name` (case-insensitive) against the `artistNames` array. Maps matching events to clean event objects.
- `pickThumbUrl(images)` — selects smallest 4_3 or 3_2 ratio image from Ticketmaster attraction images array. Returns null if none.
- `getConfiguredLocation()` — reads lat/lon/radius from DB settings, falls back to env vars, then hardcoded defaults (51.2217, 6.7762, 65).

#### `src/db.js` (extended)
New `events` table added to `initSchema`:

```sql
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  artist_name TEXT NOT NULL,
  venue_name TEXT NOT NULL,
  venue_city TEXT NOT NULL,
  venue_lat REAL,
  venue_lon REAL,
  datetime TEXT NOT NULL,
  ticket_url TEXT,
  event_url TEXT NOT NULL,
  thumb_url TEXT,
  notified_at INTEGER
);
```

New functions:
- `upsertEvent(event)` — `INSERT OR IGNORE` by id
- `getUpcomingEvents()` — `WHERE datetime >= now`, sorted ASC by datetime
- `getUnnotifiedEvents()` — `WHERE notified_at IS NULL AND datetime >= now`
- `markEventNotified(id)`

Clean event object (camelCase input to `upsertEvent`):
```
{ id, artistName, venueName, venueCity, venueLat, venueLon,
  datetime, ticketUrl, eventUrl, thumbUrl }
```

#### `src/sync.js` (extended)
After release sync completes, runs `syncEvents(artists)`:
1. If `TICKETMASTER_API_KEY` not set, log and return
2. Call `fetchNearbyEvents(lat, lon, radiusKm)` — one API call
3. Call `filterByFollowedArtists(rawEvents, artists.map(a => a.name))`
4. `upsertEvent` each result
5. `getUnnotifiedEvents()` → `sendEventWebPush` + `sendEventNtfy` → `markEventNotified`

#### `src/notifications.js` (extended)
Two new functions:
- `sendEventWebPush(event)` — payload: `{ title: "{artist_name} @ {venue_city}", body: "{date} · {venue_name}" }`
- `sendEventNtfy(event)` — title: same; click: `event_url`

#### `src/server.js` (extended)
- `GET /api/events` — returns `db.getUpcomingEvents()`
- `GET /api/settings` — adds `eventsLat`, `eventsLon`, `eventsRadiusKm`
- `POST /api/settings` — saves `eventsLat`, `eventsLon`, `eventsRadiusKm`

### Frontend

#### New files

**`client/src/components/AppLayout.jsx`**
Shared layout wrapper. AppBar with logo/wordmark, top tabs (Releases | Events), Settings icon. Accepts `activeTab` prop and optional `extraActions` node for right-side toolbar buttons.

**`client/src/pages/Events.jsx`**
Fetches `/api/events` on mount, renders list of `EventCard` components. Empty state: `LogoMark(size=64)` + "No upcoming events near you."

**`client/src/components/EventCard.jsx`**
- 48×48px rounded-square attraction image (`thumb_url`; fallback: MicIcon placeholder)
- Artist name (bold), date + city (secondary), venue name (disabled)
- Green **Tickets** button linking to `ticket_url`; grey outlined **Info** button to `event_url` if no ticket link

#### Modified files

**`client/src/pages/Feed.jsx`** — remove inline AppBar, wrap content with `AppLayout activeTab="releases"`

**`client/src/App.jsx`** — add `/events` route

**`client/src/pages/Settings.jsx`** — add "Events Location" section (lat/lon/radius fields)

### Configuration

#### Environment variables

| Variable | Default | Description |
|---|---|---|
| `TICKETMASTER_API_KEY` | (none — required) | Ticketmaster Discovery API key |
| `EVENTS_LAT` | `51.2217` | Home latitude (Düsseldorf) |
| `EVENTS_LON` | `6.7762` | Home longitude |
| `EVENTS_RADIUS_KM` | `65` | Search radius in km |

Register free at: https://developer.ticketmaster.com

**`docker-compose.yml`** — add four new env vars with defaults.

## Error Handling

| Scenario | Behaviour |
|---|---|
| `TICKETMASTER_API_KEY` missing | Events sync skipped; `/api/events` returns `[]`; Events tab shows empty state |
| Ticketmaster API error | Logged, sync aborts event step (releases unaffected) |
| No followed artists in results | Zero events stored — empty state in UI |
| No events in radius | Events tab shows empty state — no error |
| Past events | `getUpcomingEvents` filters `datetime >= now`; never shown |

## New Files

```
src/events.js
client/src/components/AppLayout.jsx
client/src/components/EventCard.jsx
client/src/pages/Events.jsx
```

## Modified Files

```
src/db.js
src/sync.js
src/notifications.js
src/server.js
client/src/App.jsx
client/src/pages/Feed.jsx
client/src/pages/Settings.jsx
docker-compose.yml
```
