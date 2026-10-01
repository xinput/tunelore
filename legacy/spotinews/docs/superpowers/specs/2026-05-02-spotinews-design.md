# SpotiNews — Design Spec
**Date:** 2026-05-02  
**Status:** Approved

## Overview

Self-hosted PWA that replaces Spotify's removed "releases from followed artists" feature. Runs as a single Docker container on a Raspberry Pi. Checks all followed artists daily, displays new releases in a timeline feed, and sends push notifications via Web Push (VAPID) and ntfy.

---

## Stack

| Layer | Choice | Reason |
|---|---|---|
| Backend | Node.js + Express | Low RAM, single process, good Spotify SDK ecosystem |
| Frontend | React + Vite + MUI v5 (MD3 theme) | Modern, MUI3 look, fast builds |
| PWA | vite-plugin-pwa | Service worker + manifest generation |
| Database | SQLite (better-sqlite3) | Zero extra container, file-based, sufficient for personal use |
| Scheduler | node-cron | Built into backend, no separate process |
| Push notifications | web-push (VAPID) + ntfy HTTP POST | Dual channel: native PWA push + ntfy app on iPhone |
| Containerisation | Docker + docker-compose | Single container for app |

---

## Containers

```yaml
services:
  app:
    build: .
    ports: ["3000:3000"]
    volumes: ["./data:/app/data"]   # SQLite + VAPID keys persist here
    environment:
      - SPOTIFY_CLIENT_ID
      - SPOTIFY_CLIENT_SECRET
      - NTFY_URL          # e.g. http://192.168.1.x:8080
      - NTFY_TOPIC
      - HOST=0.0.0.0
      - PORT=3000
```

ntfy is **not** a container here — user points `NTFY_URL` at their existing ntfy instance.

---

## Project Structure

```
spotinews/
├── docker-compose.yml
├── Dockerfile
├── package.json
├── data/                    # gitignored, mounted volume
│   └── spotinews.db
├── src/
│   ├── server.js            # Express app, routes, static serving
│   ├── spotify.js           # OAuth, token refresh, API client
│   ├── scheduler.js         # node-cron daily job
│   ├── notifications.js     # web-push + ntfy HTTP POST
│   └── db.js                # SQLite schema + queries
└── client/
    ├── index.html
    ├── vite.config.js
    ├── public/
    │   └── icons/           # PWA icons (192, 512)
    └── src/
        ├── main.jsx
        ├── App.jsx           # MUI ThemeProvider + Router
        ├── theme.js          # MUI3 dark theme config
        ├── pages/
        │   ├── Feed.jsx      # Timeline grouped feed
        │   ├── Settings.jsx  # ntfy config, VAPID, manual sync
        │   └── Login.jsx     # "Connect Spotify" button
        └── components/
            └── ReleaseCard.jsx
```

---

## Database Schema

```sql
CREATE TABLE tokens (
  id INTEGER PRIMARY KEY,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL     -- unix timestamp
);

CREATE TABLE releases (
  id TEXT PRIMARY KEY,             -- Spotify album ID
  artist_id TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL,              -- 'album' | 'single' | 'ep'
  release_date TEXT NOT NULL,      -- ISO date string
  spotify_url TEXT NOT NULL,       -- https://open.spotify.com/album/{id}
  spotify_uri TEXT NOT NULL,       -- spotify:album:{id}
  cover_url TEXT,
  notified_at INTEGER              -- unix timestamp, NULL = not yet notified
);

CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- keys: vapid_public_key, vapid_private_key, last_checked
```

---

## API Routes

| Method | Path | Description |
|---|---|---|
| GET | `/auth/login` | Redirect to Spotify OAuth |
| GET | `/auth/callback` | Handle OAuth code, store tokens, redirect to `/` |
| GET | `/api/releases` | Return all releases, sorted by release_date desc |
| POST | `/api/sync` | Trigger manual sync (returns 202) |
| GET | `/api/vapid-public-key` | Return VAPID public key for frontend subscription |
| POST | `/api/push-subscribe` | Store push subscription from browser |
| DELETE | `/api/push-subscribe` | Remove push subscription (body: `{ endpoint }`) |
| GET | `*` | Serve React build (SPA fallback) |

---

## OAuth Flow

1. No tokens in DB → frontend redirects to `/auth/login`
2. `/auth/login` → redirects to Spotify with scopes: `user-follow-read`
3. Spotify redirects to `/auth/callback?code=...`
4. Server exchanges code for access + refresh tokens → store in DB
5. Redirect to `/`
6. On every API call: check `expires_at`; if within 60s → refresh first

**Redirect URI** (must be registered in Spotify Developer Dashboard):  
`http://{HOST}:{PORT}/auth/callback`  
Server prints this on startup.

**Spotify scopes required:** `user-follow-read`

---

## Daily Sync Job

Runs daily at 08:00 (configurable via env `CRON_SCHEDULE`, default `0 8 * * *`).

```
1. Load tokens from DB; refresh if needed
2. Fetch all followed artists via GET /me/following?type=artist (paginate, 50/page)
3. Determine lookback date:
   - First run (last_checked is null): now minus 3 months
   - Subsequent runs: last_checked timestamp
4. For each artist (sequential, 100ms delay between calls to respect rate limits):
   - GET /artists/{id}/albums?include_groups=album,single&limit=20
     (Spotify has no separate EP group — EPs are returned under `single`)
   - For each result: if `album_type=single` AND track_count > 2 → label as `ep`, else `single`
   - Filter: release_date >= lookback date
   - Upsert into releases table (INSERT OR IGNORE)
5. Collect newly inserted releases (notified_at IS NULL)
6. For each new release:
   - POST to ntfy: title="{Artist} released {title}", body="{type}", click={spotify_url}
   - Send Web Push to all subscriptions: same content, action opens spotify_uri
   - Mark notified_at = now
7. Update settings.last_checked = now
```

**Rate limit handling:** If Spotify returns 429, abort current run, log warning. Will retry next scheduled run.

**Stale push subscriptions:** If web-push returns HTTP 410 (Gone), delete subscription from DB.

---

## Responsive Layout

App targets both mobile (iPhone PWA) and desktop (browser or installed PWA).

| Breakpoint | Feed layout | Card size |
|---|---|---|
| `xs` / `sm` (< 900px) | Single column, full width | Compact: 56px cover thumbnail |
| `md`+ (≥ 900px) | Two-column grid per timeline group | Larger: 80px cover thumbnail |
| `lg`+ (≥ 1280px) | Three-column grid per timeline group | Same as md |

Timeline section headers span full width at all breakpoints. MUI `Grid2` used for responsive columns.

---

## Frontend — Feed Page

Timeline groups, sorted newest first:

- **Today** — releases from today
- **This Week** — last 7 days (excluding today)
- **This Month** — last 30 days (excluding this week)
- **Older** — everything else

Each `ReleaseCard` shows:
- Cover art (fallback: colored placeholder with music note icon)
- Release title
- Artist name
- Release type chip: ALBUM / SINGLE / EP (colour-coded)
- Relative date (e.g. "2 days ago")
- Click/tap → opens Spotify deep link (`spotify:album:{id}`, falls back to `https://open.spotify.com/album/{id}`)

Empty state: "No releases yet. Click sync to fetch." with a sync button.

---

## Frontend — Settings Page

- **Spotify**: Connected status + "Disconnect" button (clears tokens)
- **ntfy**: URL field + topic field (reads from env but overridable, stored in settings table)
- **Push notifications**: "Subscribe this device" button → requests permission → POSTs subscription to `/api/push-subscribe`. Shows status: subscribed / not subscribed.
- **VAPID public key**: Display only (for manual subscription setup)
- **Manual sync**: "Sync now" button → POST `/api/sync` → shows spinner → success/error toast
- **Last synced**: timestamp from settings table

---

## PWA Configuration

```json
// manifest.json (generated by vite-plugin-pwa)
{
  "name": "SpotiNews",
  "short_name": "SpotiNews",
  "display": "standalone",
  "background_color": "#1a1a2e",
  "theme_color": "#6650A4",
  "start_url": "/",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

Service worker handles:
- `push` event → `showNotification(artist + title, { body: type, data: { url: spotify_uri } })`
- `notificationclick` event → `clients.openWindow(spotify_uri)`

**Platform requirements:**
- **iOS (iPhone)**: Must add PWA to home screen for push notifications (iOS 16.4+). Deep links open Spotify app via `spotify:` URI.
- **Desktop (Chrome/Edge/Firefox)**: Push works in browser without installation. Browser must be running. Installing the PWA via browser "Install app" prompt enables background push. Deep links open Spotify desktop app via `spotify:` URI, fallback to web.
- **Desktop (Safari/macOS)**: Same as iOS — must install PWA to dock (macOS Sonoma+) for push.

---

## Notifications

### Web Push
- VAPID keypair generated on first start, stored in `settings` table
- `web-push` npm package sends to all stored subscriptions
- Notification payload: `{ title: "{Artist} — {Title}", body: "{TYPE} · {date}", data: { spotifyUri, spotifyUrl } }`
- 410 responses → delete subscription

### ntfy
- Simple HTTP POST to `{NTFY_URL}/{NTFY_TOPIC}`
- Headers: `Title`, `Tags: musical_note`, `Click: {spotify_url}`
- ntfy app on iPhone subscribed to same topic + server URL
- Failure is non-fatal (logged, job continues)

---

## Dockerfile

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build          # builds client/ into dist/

FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY src/ ./src/
EXPOSE 3000
CMD ["node", "src/server.js"]
```

---

## Error Handling Summary

| Scenario | Behaviour |
|---|---|
| Spotify token expired | Auto-refresh; if refresh fails → clear tokens, frontend redirects to login |
| Spotify 429 rate limit | Abort run, log warning, retry next scheduled run |
| ntfy unreachable | Log error, continue job — non-fatal |
| Push subscription 410 | Delete stale subscription from DB |
| No artists followed | Log info, skip sync |
| DB locked | better-sqlite3 is synchronous — no concurrent writes |

---

## Out of Scope

- Multi-user support
- Playlist integration
- Filtering by release type in UI (show all)
- Offline caching of release data (beyond what SQLite provides)
