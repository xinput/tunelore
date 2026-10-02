# Tunelore: merge Spotinews into your_spotify

- **Date:** 2026-10-01
- **Status:** approved design, ready for an implementation plan
- **Repo:** https://github.com/xinput/tunelore (private fork of [your_spotify](https://github.com/Yooooomi/your_spotify), GPL-3.0)
- **Source of Spotinews code:** `legacy/spotinews/` (Spotinews 1.0.4, removed when the merge is done)

## 1. Goal

Tunelore is one self-hosted app with one Spotify login. It combines:

- **Listening statistics** from your_spotify (unchanged).
- **New-release alerts** and **concert alerts** from Spotinews.
- **Synergy:** listening history decides which artists get alerts and how feeds are ranked.

### Decisions

| Topic | Decision |
| --- | --- |
| Approach | Port Spotinews into upstream conventions (TypeScript, Mongoose, existing auth). No sidecar service. |
| Alert scope | Followed artists **plus** artists with at least N plays in the last D days. N and D are per-user settings (defaults: 20 plays, 180 days). |
| Users | Per-user data model from the start. Only one user for now. |
| Spotinews data | Fresh start. The first sync per user is a silent baseline. No import of `spotinews.db`. |
| Rebrand | Theme rebrand in v1: palette, logo, favicons, manifest, display strings, login splash. No layout redesign. |
| Synergy in v1 | Ranking by play count, plus cross-links between artist page, releases and concerts. |
| Deployment | Keep upstream layout: separate `server`, `client` and `mongo` containers. |
| CPU architecture | `linux/amd64` only. arm64 is dropped for now. |

### Out of scope for v1

- Import of existing Spotinews data.
- Layout redesign beyond the theme.
- Offline support in the PWA.
- arm64 images.
- Client unit tests.

## 2. Code layout and upstream boundary

New code lives in its own folders. Upstream files only receive small hook-in edits, so `git merge upstream/master` stays easy.

- Server: `apps/server/src/tunelore/` (models, sync, events, notifications, scheduler, routes).
- Client: `apps/client/src/tunelore/` (scenes, components, API calls, service worker registration).

Upstream files that may be edited (hook-ins only):

| File | Change |
| --- | --- |
| `apps/server/src/app.ts` | Register the Tunelore router. |
| `apps/server/src/bin/www.ts` | Start the Tunelore scheduler next to `dbLoop()`. |
| `apps/server/src/tools/oauth/credentials.ts` | Add the `user-follow-read` scope. |
| `apps/server/src/tools/apis/spotifyApi.ts` | Add `followedArtists()` and `artistAlbums(id)`. |
| `apps/server/package.json` | Add `web-push`, `node-cron`, `vitest`, `mongodb-memory-server`, `supertest`. |
| `apps/client/src/App.tsx` | Add routes `/releases` and `/concerts`. |
| `apps/client/src/components/Layout/Sider/useLinks.tsx` | Add the "Radar" link group. |
| `apps/client/src/scenes/ArtistStats/ArtistStats.tsx` | Add one `<ArtistRadar artistId=… />` grid item. |
| `apps/client/src/scenes/Settings/Settings.tsx` | Add the `/settings/radar` tab. |
| `apps/client/src/services/theme.ts` | Brand palette. |
| `apps/client/src/index.tsx` | Register the service worker. |
| `apps/client/public/*` | Brand icons, `manifest.json`, `sw.js`. |
| Display strings | "Your Spotify" becomes "Tunelore". |

## 3. Data model

All new collections use the prefix `tl_`. Models live in `apps/server/src/tunelore/models.ts`. The upstream `User` schema and `database/Models.ts` are not changed.

### Shared collections (one document per item, for all users)

**`tl_releases`**
- `id` (Spotify album ID, unique), `artistId`, `artistName`, `title`, `type` (`album` | `single` | `ep`; EP = Spotify `single` with more than 2 tracks, as in Spotinews), `releaseDate`, `spotifyUrl`, `spotifyUri`, `coverUrl`, `firstSeenAt`.

**`tl_events`**
- `id` (provider-prefixed, unique), `provider` (`eventim` | `ticketmaster` | `jambase`), `artistName`, `artistId` (Spotify ID when matched, else null), `eventName`, `performers`, `venueName`, `venueCity`, `venueLat`, `venueLon`, `datetime`, `ticketUrl`, `eventUrl`, `thumbUrl`.

**`tl_global`** (single document)
- VAPID public and private key.
- JamBase quota: billing period and request count (limit 990 per month).

### Per-user collections

**`tl_settings`** (unique `userId`)
- `ntfy`: `url`, `topic`.
- `notify`: `releases` (bool), `events` (bool).
- `events`: `lat`, `lon`, `radiusKm`, `intervalHours` (6/12/24/48/72/168), `fallbackProviders` (bool), `lastSyncAt`.
- `scope`: `playThreshold` (default 20), `windowDays` (default 180).
- `baselineAt`: `releases`, `events` (null until the first sync).

**`tl_watchlists`** (unique `userId`)
- `followedIds` (Spotify artist IDs), `playedIds` (artist IDs above the threshold), `followScopeMissing` (bool), `updatedAt`.
- Rebuilt on every release sync. Feeds only show items whose artist is in `followedIds ∪ playedIds`.

**`tl_alerts`** (notification ledger)
- `userId`, `kind` (`release` | `event`), `itemId`, `status` (`notified` | `baseline`), `at`.
- Unique index on (`userId`, `kind`, `itemId`): each user gets each alert at most once.

**`tl_push_subscriptions`**
- `userId`, `endpoint` (unique), `keys.p256dh`, `keys.auth`, `createdAt`.

### Play counts

Play counts come from upstream's `infos` collection: count documents per `primaryArtistId` where `owner = userId` and `played_at >= now - windowDays`. Only the primary artist counts, so guest features do not inflate counts. The same aggregation feeds the watchlist and the "Most played artist" sort.

## 4. Sync and alert flow

### Scheduler (`tunelore/scheduler.ts`, node-cron)

- Starts with the server, next to upstream's 120 s play poller.
- **Release sync:** hourly tick; a user is due when `now - releases.lastSyncAt >= releases.intervalHours` (6/12/24/48/72/168, default 24, set in Settings → Radar). Replaced the former global `RELEASE_CRON` (2026-10-02).
- **Event sync:** an hourly tick. A user is due when `now - events.lastSyncAt >= intervalHours`.
- Each job holds a lock (reuse upstream `tools/lock.ts`), so runs never overlap.

### Release sync

1. For each user: rebuild the watchlist. Followed artists come from `GET /me/following?type=artist`; played artists come from the play-count aggregation.
2. Merge all users' watched artist IDs and remove duplicates. Fetch each artist's albums once (`include_groups=album,single`, lookback window as in Spotinews).
3. Upsert results into `tl_releases` by album ID.
4. For each user: select releases of their watched artists without a ledger entry.
   - If `baselineAt.releases` is null: write `baseline` entries, send nothing, set `baselineAt.releases`.
   - Otherwise: notify, then write `notified` entries.

### Event sync (per due user)

1. Eventim search per watched artist. Name matching (word boundary) and the tribute-act filter are ported unchanged.
2. Only when Eventim fails **and** `fallbackProviders` is on: Ticketmaster geo search at the user's location, and JamBase within the global monthly quota.
3. Deduplicate by artist name + date. Upsert into `tl_events`.
4. Filter by the user's radius (haversine on `venueLat`/`venueLon`).
5. Ledger and baseline logic as for releases (`baselineAt.events`). Set `events.lastSyncAt`.

### Spotify access

- Use upstream's `SpotifyAPI` class (token refresh) and queued HTTP client (rate limits).
- New methods: `followedArtists()` (paginated) and `artistAlbums(id)`.
- `user-follow-read` is a new scope. Until the user logs in again, `/me/following` returns 403. Then the sync logs a warning, sets `followScopeMissing`, uses played artists only, and the UI shows a re-login hint.

### Error handling

- A failure for one artist is logged; the sync continues with the next artist.
- A failure on one notification channel does not block the other. The alert is still written as `notified`, so retries never send duplicates (same behaviour as Spotinews).
- A push endpoint that answers HTTP 410 is deleted.

## 5. UI

New code in `apps/client/src/tunelore/`.

### Navigation

New sidebar group **"Radar"** between "Tops" and "With people":
- **Releases** (`/releases`)
- **Concerts** (`/concerts`)

### Releases page

- Cards: cover, title, artist, type, release date.
- Reason badge: "Followed", "N plays", or both.
- Sort: "Newest" (default) or "Most played artist".
- Filters: type (album, single, EP) and source (followed, played).
- Actions: play button (upstream `PlayButton`), "Open in Spotify". The artist name links to `/artist/:id`.

### Concerts page

- Cards ported from Spotinews: venue, city, date, distance. Events at the same venue and date are grouped; several artists at one venue and date form a festival card.
- Detail sheet and `.ics` export are kept.
- The title rule (festival name, else event name, else artist name) becomes **one shared helper**, used by card, detail sheet and `.ics` export.
- Sort: "Soonest" (default) or "Most played artist".
- The artist name links to `/artist/:id` when `artistId` is known.

### Artist page

`ArtistStats.tsx` gets one grid item `<ArtistRadar artistId=… />`: latest 3 releases and next 3 concerts within the user's radius. It renders nothing when both lists are empty.

### Settings tab `/settings/radar`

- **Alert scope:** play threshold, window in days.
- **Notifications:** switches for releases and concerts; ntfy URL and topic; "Enable push on this device"; "Send test notification".
- **Concerts:** location (lat/lon, "Use my location"), radius, sync interval, fallback providers switch.
- Re-login hint when `followScopeMissing` is true.
- iOS hint: push needs "Add to Home Screen" (iOS 16.4 or later).

### Theme rebrand

Source: `assets/tunelore-brand-package/`.

- `services/theme.ts`: palette from `brand/palette.json` (`#00E5AB` primary, `#3B82F6` secondary, `#0B0F14` background, `#1A1F26` surface, `#E5E7EB` text). Dark first.
- Logo, favicons, app icon and `manifest.json` from the package.
- Login page uses `tunelore-splash-login-1920x390.png`.
- Display strings: "Your Spotify" becomes "Tunelore".

## 6. Notifications and PWA

### Origins

Client (`:3000`) and server (`:8080`) are separate origins. The service worker lives on the client origin. The client creates the push subscription and POSTs it to the server with the existing cookie and CORS setup. The server sends directly to the push service.

### Server (`tunelore/notifications.ts`)

- VAPID keys are generated on first boot and stored in `tl_global`.
- Routes (all behind upstream `logged` middleware):
  - `GET /tunelore/push/key`: VAPID public key.
  - `POST /tunelore/push/subscribe`, `DELETE /tunelore/push/subscribe`.
  - `POST /tunelore/notify/test`.
- `notify(user, alerts)` sends to all push subscriptions of the user and to the user's ntfy topic, if set.
- Message formats (from Spotinews):
  - Release: "New single: Artist – Title", cover as image, click opens the Spotify deep link.
  - Concert: artist, venue, city, date; click opens the ticket URL.
  - ntfy uses the `Click` and `Attach` headers.
- **Burst limit:** more than 5 new alerts for one user in one sync produce one summary notification (for example "7 new releases") instead of single notifications.

### Client PWA

- `public/sw.js` (hand-written): `push` handler shows the notification; `notificationclick` opens the URL. No offline cache. rsbuild copies `public/` unchanged.
- `manifest.json`: name "Tunelore", `display: standalone`, brand icons, theme colour.
- Service worker registration in `index.tsx`. Push permission is requested only from a user click in Settings.
- Push requires HTTPS through the reverse proxy.

## 7. Deployment and CI

### Images (GHCR, `linux/amd64` only)

- `ghcr.io/xinput/tunelore-server` from `Dockerfile.server.production`.
- `ghcr.io/xinput/tunelore-client` from `Dockerfile.client.production` (keeps `serve`).
- Dockerfiles stay nearly unchanged; new code is inside `apps/`, which they already copy.

### Workflows

- Delete upstream `nightly.yml` and `release.yml` (they push to the upstream Docker Hub and trigger on every tag).
- `ci.yml`: on push and pull request: typecheck, lint (upstream oxlint/oxfmt), vitest.
- `release.yml`: on push to `main`, after CI passes: bump the patch version, tag `v*`, create a GitHub release, dispatch the image build. Versions are never bumped by hand.
- `docker.yml`: on `v*` tag: build both images with buildx for `linux/amd64`, tag `vX.Y.Z` and `latest`.

### Versions

- Tunelore has its own version line, starting at `0.1.0` in the root `package.json`.
- Upstream tags are never pushed to `origin`.

### Compose

`docker-compose.tunelore.yml` with `server`, `client`, `mongo:8`. Database name `tunelore`.

| Variable | Source | Notes |
| --- | --- | --- |
| `API_ENDPOINT`, `CLIENT_ENDPOINT` | upstream | required |
| `SPOTIFY_PUBLIC`, `SPOTIFY_SECRET` | upstream | existing Spotify app works; add the new callback URL in the Spotify dashboard |
| `MONGO_ENDPOINT` | upstream | `mongodb://mongo:27017/tunelore` |
| `TICKETMASTER_API_KEY`, `JAMBASE_API_KEY` | new | optional, fallback providers only |
| `EVENTS_DEFAULT_RADIUS_KM` | new | default for new users |

### Cut-over

1. Start Tunelore and log in with Spotify (new scope).
2. Wait for the silent baseline sync.
3. Enable push on each device and configure ntfy.
4. Stop Spotinews.

### Upstream merges

Manual: `git fetch upstream && git merge upstream/master`. Conflicts are expected in the hook-in files listed in section 2, and also in: the three `package.json` version fields (keep ours), the deleted upstream workflows (keep deleted), `Dockerfile.server.production`, `apps/client/scripts/run/variables.sh`, `Sider.tsx` and `githubApi.ts`.

## 8. Testing

### Server

- **Framework:** vitest in `apps/server`.
- **Database:** `mongodb-memory-server`, started once per test file, cleared before each test.
- **External services** are never called. Spotify, Eventim, Ticketmaster, JamBase, web-push and ntfy are mocked with `vi.mock` or a fetch stub. Fixtures are ported from Spotinews.

Coverage:

- **Ported Spotinews suites:** event matching and tribute-act filter, deduplication, festival grouping, notification payloads, 410 cleanup, JamBase quota.
- **Watchlist:** followed plus played above threshold; window boundary; primary artist only; 403 fallback when the follow scope is missing.
- **Ledger and baseline:** first sync writes `baseline` and sends nothing; second sync notifies only new items; unique index blocks duplicates; two users are independent.
- **Burst limit:** more than 5 alerts produce one summary.
- **Radius filter:** inside and outside the radius.
- **Routes:** supertest against the express app with a signed JWT cookie. Every `/tunelore/*` route rejects unauthenticated requests; settings input is validated with zod.

### Client

No unit tests in v1. Manual check before cut-over:

1. Log in again with the new scope.
2. Silent baseline completes without notifications.
3. Push on desktop and on the iPhone home-screen app; test notification arrives.
4. Artist page shows releases and concerts.

### CI gate

`ci.yml` must pass before release and image builds run.
