# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

SpotiNews is a self-hosted PWA that tracks Spotify-followed artists and notifies the user (via web push and/or [ntfy](https://ntfy.sh)) about new releases and nearby live events. Node/Express backend + SQLite, React frontend, deployed as a single Docker container to something like a Raspberry Pi (see `SETUP.md`).

## Commands

```bash
npm run dev          # runs server (--watch) and Vite dev server concurrently
npm run dev:server   # backend only, on PORT (default 3000), proxies /api and /auth from Vite
npm run dev:client   # frontend only (Vite)
npm run build         # vite build -> dist/
npm start             # production: node src/server.js (serves dist/ + API)

npm test              # vitest run --config vitest.config.mjs (tests/**/*.test.js)
npm run test:watch    # vitest watch mode
npx vitest run tests/sync.test.js              # run a single test file
npx vitest run tests/sync.test.js -t "name"    # run a single test by name

npm run gen-icons     # regenerate PWA icons from source SVG (scripts/gen-icons.mjs)
```

No lint script is configured in `package.json`.

Tests set `process.env.DB_PATH = ':memory:'` in `beforeEach` and call `db._closeDb()` in `afterEach` (see `tests/sync.test.js`) — follow this pattern for any new test touching `src/db.js`, since the DB module is a lazy singleton keyed off `DB_PATH`.

## Architecture

**Backend (`src/`)** is CommonJS, one module per concern, wired together in `src/server.js`:

- `db.js` — better-sqlite3 wrapper, lazy singleton (`getDb()`), owns schema (`initSchema` runs `CREATE TABLE IF NOT EXISTS` + best-effort `ALTER TABLE ADD COLUMN` for migrations — there is no migration framework, just idempotent `ALTER`s wrapped in try/catch). All DB access for the rest of the app goes through this module's exported functions, not raw SQL elsewhere.
- `spotify.js` — OAuth (auth-code flow, token refresh) and Spotify Web API calls (followed artists, artist albums). Tokens live in the `tokens` table (single row, `id = 1`).
- `events.js` — three independent live-event provider integrations, each with its own fetch + normalize function, all converging on the same internal event shape (`{ id, artistName, eventName, venueName, venueCity, venueLat, venueLon, datetime, ticketUrl, eventUrl, thumbUrl, ... }`):
  - **Eventim** (`fetchEventimEventsForArtists`) — no API key, always runs, is the primary source. Does per-artist name matching against search results (word-boundary regex, tribute-act filtering) since the API isn't artist-ID based.
  - **Ticketmaster** (`fetchNearbyEvents` + `filterByFollowedArtists`) — geo search then filtered client-side against followed-artist names.
  - **Jambase** (`fetchJambaseEventsForArtists`) — artist-ID based, has a hard monthly request quota (990) tracked in the `settings` table via `checkAndIncrementJambaseQuota`/`getJambaseBillingPeriod`.
  - Ticketmaster and Jambase are **fallback-only**: `sync.js` only calls them when `events_fallback_providers` setting is enabled *and* Eventim's fetch had an error. `deduplicateEvents` then merges all provider results by `artistName + date`.
- `sync.js` — orchestration layer. `runReleaseSync` and `runEventsSync` each independently re-fetch followed artists (documented trade-off, see comment in `runSync`) then upsert + notify for whatever's new (`db.getUnnotified*` / `markNotified`/`markEventNotified`). `runSync` runs both sequentially.
- `notifications.js` — web-push (VAPID keys auto-generated on first boot via `initVapid`, stored in `settings`) and ntfy (plain HTTP POST) delivery for both releases and events. Push subscriptions live in `push_subscriptions`; a 410 response from a push endpoint deletes the stale subscription.
- `scheduler.js` — `node-cron` jobs. Release sync runs on a fixed cron (`CRON_SCHEDULE` env, default daily 8am). Event sync interval is user-configurable (6/12/24/48/72/168h via Settings UI → `scheduleEventsCron`, mapped through `INTERVAL_TO_CRON`) and is rescheduled at runtime when the setting changes.
- `server.js` — Express routes only; also does event **grouping for display** (`groupEventsForDisplay`): raw per-artist event rows sharing the same venue+date get collapsed into a single card, and turned into a synthetic `is_festival` event when multiple distinct artists share a venue/date. This grouping is display-only and happens on every `/api/events` request — it does not mutate stored rows.

**Frontend (`client/src/`)** is a Vite + React 18 + MUI SPA (`react-router-dom`), built as an injectManifest PWA (`sw.js`, via `vite-plugin-pwa`) for install/offline/push support. Routes (`App.jsx`): `/` (Feed, releases), `/events`, `/settings`, `/login` — all gated on `/api/status` auth state except `/login`. Dev server proxies `/api` and `/auth` to the backend on port 3000 (`vite.config.mjs`).

Event title logic (which field to show as the card's title — `festival_name` for grouped festivals, else `event_name` falling back to `artist_name`) is duplicated across `EventCard.jsx`, its own `.ics` export (`buildIcs`), and `EventDetailSheet.jsx`. When changing this rule, update all three call sites or they will disagree with each other.

**Data flow summary:** Spotify OAuth → followed artists → (a) new albums → `releases` table → push/ntfy, and (b) live events fetched per-artist across 3 providers → deduped/normalized → `events` table → push/ntfy → grouped for display at request time.

## Config

Runtime config is env vars (see `.env.example`) with several overridable at runtime via the Settings UI, persisted in the `settings` key/value table and taking precedence over env vars where both exist (e.g. `ntfy_url`, `events_lat/lon/radius_km`, `metadata_provider`, `events_fallback_providers`). `REDIRECT_URI` is auto-derived from the request's `Host`/`X-Forwarded-Proto` headers when unset.

Docker deploy: multi-stage `Dockerfile` (build stage runs `npm run build`; runtime stage copies `dist/` + `src/` + production `node_modules`), `docker-compose.yml` mounts `./data` for the SQLite file.
