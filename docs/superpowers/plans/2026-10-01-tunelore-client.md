# Tunelore Client (Plan 2 of 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Radar UI (releases, concerts, artist radar, settings), web push, and the Tunelore theme rebrand to `apps/client`.

**Architecture:** New code lives in `apps/client/src/tunelore/`. Upstream files get only the hook-in edits from spec section 2. Tunelore has its own axios instance with the same `baseURL` and `withCredentials` as upstream, so upstream `services/apis/api.ts` stays unchanged. The service worker is a hand-written `public/sw.js`.

**Tech Stack:** React 19, MUI 9, react-router 7, axios, date-fns 4, rsbuild.

**Spec:** `docs/superpowers/specs/2026-10-01-tunelore-merge-design.md`

**Depends on:** Plan 1 (`2026-10-01-tunelore-server.md`), Task 11 route table and Tasks 8–9 response/payload types.

## Global Constraints

- Client unit tests are out of scope (spec §1). Each task is verified by `pnpm --filter @your_spotify/client typecheck`, `pnpm --filter @your_spotify/client lint`, `pnpm --filter @your_spotify/client build`, plus the manual check in the task.
- No layout redesign beyond the theme. Use upstream components (`Header`, `TitleCard`, `Masonry`, `ButtonsHeader`, `SettingLine`, `Text`, `IdealImage`) for structure.
- Palette (from `assets/tunelore-brand-package/brand/palette.json`): primary `#00E5AB`, secondary `#3B82F6`, background `#0B0F14`, surface `#1A1F26`, text `#E5E7EB`. Dark first.
- Display string "Your Spotify" becomes "Tunelore" everywhere the user sees it.
- Push permission is requested only from a user click in Settings. No offline cache in the service worker.
- iOS hint copy: `On iPhone, push works only after "Add to Home Screen" (iOS 16.4 or later).`
- Commits: `git -c user.name=xinput -c user.email=xinput@proton.me commit …`.

## Review Focus

1. **Push on a browser without `PushManager` or `serviceWorker`** (Firefox private window, iOS Safari outside home-screen mode): the "Enable push" control must show the iOS hint or "Not supported on this browser" instead of throwing. Handled in Task 6 `pushSupport()`.
2. **Permission denied**: clicking "Enable push" after the user blocked notifications must show "Notifications are blocked in the browser settings", not hang. Task 6.
3. **Empty feeds** (fresh install before the first sync, or empty watchlist): Releases and Concerts pages show an explanatory empty state ("Nothing yet. Tunelore checks for new releases every day."), not a blank page or spinner forever. Tasks 3–4.
4. **Festival card with many artists**: each artist with `artistId` links to `/artist/:id`; artists without `artistId` render as plain text; the title rule comes from the one shared helper. Task 4.
5. **Album play without an active Spotify device or without Premium**: show the same messages upstream shows for tracks ("no active player detected" / "without a premium account") through the upstream `alertMessage` action. Task 3.

---

## File Structure

```
apps/client/
  public/sw.js                           push + notificationclick handlers
  public/manifest.json                   rebranded (modify)
  public/index.html                      title/meta/icons (modify)
  public/*.png, favicon.ico              brand icons (replace)
  public/tunelore-splash-login.png       login splash
  src/tunelore/
    api.ts                               axios instance + typed calls for /tunelore/*
    types.ts                             response types mirrored from Plan 1
    eventTitle.ts                        getEventTitle() shared title rule
    ics.ts                               buildIcs(event)
    push.ts                              pushSupport(), registerServiceWorker(), enablePush(), disablePush()
    releases/ReleasesPage.tsx, ReleaseCard.tsx
    concerts/ConcertsPage.tsx, EventCard.tsx, EventDetailSheet.tsx
    artist/ArtistRadar.tsx
    settings/RadarSettings.tsx            all cards of the /settings/radar tab
    common/ReasonBadge.tsx, EmptyFeed.tsx, SortSelect.tsx
```

---

### Task 1: Theme rebrand

**Files:**
- Modify: `apps/client/src/services/theme.ts`, `apps/client/src/index.css` (`.dark-vars`, `.light-vars`, `--accent`)
- Modify: `apps/client/public/index.html`, `apps/client/public/manifest.json`
- Replace: `apps/client/public/favicon.ico`, `logo192.png`, `logo512.png`, `logo.svg` (delete if unused after the change)
- Create: `apps/client/public/tunelore-splash-login.png`, `apps/client/public/tunelore-logo.png`
- Modify: `apps/client/src/components/Layout/Sider/SiderTitle/SiderTitle.tsx`, `apps/client/src/scenes/Settings/Settings.tsx` (subtitle string), `apps/client/src/scenes/Account/Login/Login.tsx` (splash image), any other hit of `grep -rn "Your Spotify" apps/client/src apps/client/public`
- Replace: `apps/server/src/public/your_spotify_1200.png` is referenced by `index.html` og:image — point og:image at `/tunelore-logo.png` on the client instead; leave the server file untouched.

- [ ] **Step 1: Copy brand assets**

```bash
B=assets/tunelore-brand-package
cp $B/icons/tunelore-favicon-192.png apps/client/public/logo192.png
cp $B/icons/tunelore-favicon-512.png apps/client/public/logo512.png
cp $B/icons/tunelore-favicon-180.png apps/client/public/apple-touch-icon.png
cp $B/backgrounds/tunelore-splash-login-1920x390.png apps/client/public/tunelore-splash-login.png
cp $B/logos/tunelore-logo-full-color-transparent.png apps/client/public/tunelore-logo.png
```

Build `favicon.ico` with 16/32/48/64 from the `tunelore-favicon-*.png` files (`npx png-to-ico` or ImageMagick `convert`). Expected: files exist, `file apps/client/public/favicon.ico` reports an icon resource with 4 images.

- [ ] **Step 2: Theme**

`useTheme()` keeps the light/dark switch. Dark: `primary.main #00E5AB`, `secondary.main #3B82F6`, `background.default #0B0F14`, `background.paper #1A1F26`, `text.primary #E5E7EB`. Light: `primary.main #00A37A` (darker teal for contrast on white; check ≥ 4.5:1 on `#ffffff`), `secondary.main #3B82F6`, upstream backgrounds. In `index.css` `.dark-vars`: `--background` and `--content-background` `#0B0F14`, `--hover` `#1A1F26`, `--selected` `#232A33`, `--primary-tuple` `229, 231, 235`; global `--accent: #00E5AB`. Light vars unchanged except `--accent`.

"Dark first": when the stored user preference is `follow` and the system preference cannot be read, render dark. Do not change the server default.

- [ ] **Step 3: Strings, manifest, HTML**

`manifest.json`: `name` and `short_name` "Tunelore", icons `logo192.png` 192, `logo512.png` 512 (`purpose: "any maskable"`), `favicon.ico`, `display: "standalone"`, `theme_color: "#0B0F14"`, `background_color: "#0B0F14"`, `start_url: "/"`.
`index.html`: `<title>Tunelore</title>`, meta/og/twitter titles "Tunelore", description `Your music. Your artists. Always in tune.`, apple-touch-icon `apple-touch-icon.png`, `<meta name="theme-color" content="#0B0F14">`.
`SiderTitle.tsx`: "Tunelore". `Settings.tsx` subtitle: `Here are the settings for Tunelore, anyone with an account can access this page`.
`Login.tsx`: add `<img src="/tunelore-splash-login.png" alt="Tunelore" className={s.splash} />` above the title; `.splash { width: 100%; max-width: 960px; height: auto; }` in the login CSS module.

- [ ] **Step 4: Verify**

Run: `grep -rn "Your Spotify" apps/client/src apps/client/public` → no output. Then typecheck, lint, build (commands in Global Constraints) → all exit 0. Manual: `pnpm --filter @your_spotify/client start`, open `/login`: splash shows, tab title "Tunelore", teal accents in dark mode.

- [ ] **Step 5: Commit** — `git commit -m "feat(client): Tunelore theme and brand assets"`

---

### Task 2: API layer, types and shared helpers

**Files:**
- Create: `apps/client/src/tunelore/api.ts`, `types.ts`, `eventTitle.ts`, `ics.ts`, `common/ReasonBadge.tsx`, `common/EmptyFeed.tsx`, `common/SortSelect.tsx`

**Interfaces:**
- Consumes: Plan 1 Task 11 route table; Plan 1 types `Release`, `TlEvent`, `DisplayEvent`, `ReleaseFeedItem`, `EventFeedItem`, `Reasons`, `TlSettings`, `SettingsPatch`.
- Produces:
  - `types.ts`: client copies of those types with identical field names (dates as ISO `string`).
  - `api.ts`: `tuneloreApi = { releases(), events(), artistRadar(id), settings(), updateSettings(patch), pushKey(), subscribe(sub: PushSubscriptionJSON), unsubscribe(endpoint), testNotification(), playAlbum(uri) }`, each returning `Promise<{ data: T }>` so they work with upstream `useAPI`. Axios instance: `baseURL: window.API_ENDPOINT`, `withCredentials: true`; no 401 interceptor duplication — copy upstream's redirect-to-`/login` interceptor.
  - `eventTitle.ts`: `getEventTitle(e: Pick<EventFeedItem, "isFestival" | "festivalName" | "eventName" | "artistName">): string` — festival name when `isFestival`, else `eventName`, else `artistName`.
  - `ics.ts`: `buildIcs(e: EventFeedItem): string` — port from `legacy/spotinews/client/src/components/EventCard.jsx` `buildIcs`, with `SUMMARY` from `getEventTitle`, `PRODID:-//Tunelore//EN`; `downloadIcs(e)` triggers a file download named `${slug(title)}.ics`.
  - `ReasonBadge({ reasons }: { reasons: Reasons })` — MUI `Chip`s: "Followed" when `followed`; `${plays} plays` when `plays > 0`.
  - `EmptyFeed({ text }: { text: string })`.
  - `SortSelect<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void })`.

- [ ] **Step 1: Implement the files per Interfaces.**
- [ ] **Step 2: Verify** — typecheck and lint exit 0.
- [ ] **Step 3: Commit** — `git commit -m "feat(client): Tunelore API layer and shared helpers"`

---

### Task 3: Releases page

**Files:**
- Create: `apps/client/src/tunelore/releases/ReleasesPage.tsx`, `ReleaseCard.tsx` (+ `index.module.css`)
- Modify: `apps/client/src/App.tsx` (route `/releases` inside `PrivateRoute`)
- Modify: `apps/client/src/components/Layout/Sider/useLinks.tsx` (group "Radar" between "Tops" and "With people": "Releases" `/releases` with `NewReleases`/`NewReleasesOutlined` icons; "Concerts" `/concerts` with `Event`/`EventOutlined`)

**Interfaces:**
- Consumes: `tuneloreApi.releases`, `tuneloreApi.playAlbum`, `ReasonBadge`, `SortSelect`, `EmptyFeed` (Task 2); upstream `useAPI`, `Header` (`hideInterval`), `IdealImage`, `alertMessage`.
- Produces: `ReleasesPage` default export.

Behaviour:
- Sort `newest` (default; server order) or `plays` (by `reasons.plays` desc, then `releaseDate` desc).
- Filters: type chips (Album, Single, EP; all on by default) and source chips (Followed, Played; both on). An item passes the source filter when `followed` and Followed is on, or `plays > 0` and Played is on.
- Card: cover (`coverUrl`, 64 px; fallback `no_data.png`), title, artist name as `<Link to={`/artist/${artistId}`}>`, type label, release date (upstream `DateFormatter` when the date has day precision, else the raw string), `ReasonBadge`, play button (style copied from upstream `PlayButton`; calls `playAlbum(spotifyUri)`), "Open in Spotify" link (`spotifyUrl`, `target="_blank" rel="noreferrer"`).
- Play error: `spotifyStatus` 404 → `alertMessage({ level: "error", message: "Could not play the album, no active player detected" })`; 403 → `"You cannot play from the platform without a premium account"`; else `"Could not play album"`.
- Empty state (Review Focus 3): `Nothing yet. Tunelore checks for new releases every day.`; when filters hide everything: `No release matches these filters.`

- [ ] **Step 1: Implement; add route and sidebar group.**
- [ ] **Step 2: Verify** — typecheck, lint, build exit 0. Manual against a dev server with Plan 1 running: sidebar shows Radar group in the right place; sort and filters change the list; artist link opens the artist page; play button starts the album on an active device.
- [ ] **Step 3: Commit** — `git commit -m "feat(client): Tunelore releases page"`

---

### Task 4: Concerts page

**Files:**
- Create: `apps/client/src/tunelore/concerts/ConcertsPage.tsx`, `EventCard.tsx`, `EventDetailSheet.tsx` (+ css module)
- Modify: `apps/client/src/App.tsx` (route `/concerts`)

**Interfaces:**
- Consumes: `tuneloreApi.events`, `getEventTitle`, `downloadIcs`, `SortSelect`, `EmptyFeed` (Task 2).
- Produces: `ConcertsPage` default export.

Port `legacy/spotinews/client/src/components/EventCard.jsx` and `EventDetailSheet.jsx` to TSX and MUI 9. Keep: thumbnail, title, venue, city, date, distance (`distanceKm` rounded, `"12 km"`), ticket button, `.ics` button, festival styling. Change: every title goes through `getEventTitle`; artist names render from `artists[]` — `artistId` present → `<Link to={`/artist/${id}`}>`, else plain text (Review Focus 4); remove the local `buildIcs` copy. Sort `soonest` (default, server order) or `plays` (`plays` desc, then `datetime` asc). Empty state: `No concerts near you yet. Set your location in Settings → Radar.` with a link to `/settings/radar`.

- [ ] **Step 1: Implement; add route.**
- [ ] **Step 2: Verify** — typecheck, lint, build exit 0. Manual: festival card lists each artist with links; detail sheet and card show the same title; `.ics` file imports into a calendar with that title.
- [ ] **Step 3: Commit** — `git commit -m "feat(client): Tunelore concerts page"`

---

### Task 5: Artist radar on the artist page

**Files:**
- Create: `apps/client/src/tunelore/artist/ArtistRadar.tsx`
- Modify: `apps/client/src/scenes/ArtistStats/ArtistStats.tsx` (one `<Grid size={{ xs: 12 }}><ArtistRadar artistId={artistId} /></Grid>` as the last item of the left column)

**Interfaces:**
- Consumes: `tuneloreApi.artistRadar`, `ReleaseCard` (Task 3), `EventCard` (Task 4).
- Produces: `ArtistRadar({ artistId }: { artistId: string }): JSX.Element | null` — `null` while loading, on error, and when both lists are empty. Otherwise a `TitleCard` "Radar" with "Latest releases" (≤ 3) and "Upcoming concerts" (≤ 3), each section hidden when empty.

- [ ] **Step 1: Implement; add the grid item.**
- [ ] **Step 2: Verify** — typecheck, lint, build. Manual: artist with data shows the card; artist without data shows no card and no gap.
- [ ] **Step 3: Commit** — `git commit -m "feat(client): show releases and concerts on the artist page"`

---

### Task 6: Service worker and push

**Files:**
- Create: `apps/client/public/sw.js`, `apps/client/src/tunelore/push.ts`
- Modify: `apps/client/src/index.tsx` (call `registerServiceWorker()` after `root.render`)

**Interfaces:**
- Consumes: payload shape from Plan 1 decision 10: `{ title, body, image?, url?, uri?, tag }`; `tuneloreApi.pushKey`, `subscribe`, `unsubscribe` (Task 2).
- Produces:
  - `sw.js`: `push` → `showNotification(title || "Tunelore", { body, icon: "/logo192.png", badge: "/logo192.png", image, tag, renotify: true, data: { uri, url } })`; malformed data → title "Tunelore", empty body. `notificationclick` → close; target `uri ?? url`; no target → focus or open `/`; otherwise `clients.openWindow(target)`. No `fetch` handler, no cache.
  - `pushSupport(): "supported" | "ios-needs-home-screen" | "unsupported"` — iOS (`/iPad|iPhone|iPod/` or iPadOS desktop UA with touch) without `navigator.standalone` gives `ios-needs-home-screen`; missing `serviceWorker`, `PushManager` or `Notification` gives `unsupported`.
  - `registerServiceWorker(): void` — registers `/sw.js` when `serviceWorker` exists; errors logged, never thrown.
  - `enablePush(): Promise<"enabled" | "denied" | "unsupported">` — must be called from a click handler; `Notification.requestPermission()`; `denied` → return `"denied"`; else `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) })`, POST `subscription.toJSON()`.
  - `disablePush(): Promise<void>` — unsubscribe locally and DELETE on the server.
  - `currentPushState(): Promise<"on" | "off">`.

- [ ] **Step 1: Implement `sw.js`, `push.ts`, registration.**
- [ ] **Step 2: Verify** — typecheck, lint, build; `ls apps/client/build/sw.js` exists (rsbuild copies `public/`). Manual: DevTools → Application → Service Workers shows `/sw.js` active; DevTools "Push" test message with `{"title":"x","body":"y","url":"https://example.com"}` shows a notification and the click opens the URL.
- [ ] **Step 3: Commit** — `git commit -m "feat(client): Tunelore service worker and web push"`

---

### Task 7: Radar settings tab

**Files:**
- Create: `apps/client/src/tunelore/settings/RadarSettings.tsx`
- Modify: `apps/client/src/scenes/Settings/Settings.tsx` (tab `{ url: "/settings/radar", label: "Radar" }` shown when `!isPublic`; `<Route path="/radar" element={<RadarSettings />} />`)

**Interfaces:**
- Consumes: `tuneloreApi.settings`, `updateSettings`, `testNotification` (Task 2); `pushSupport`, `enablePush`, `disablePush`, `currentPushState` (Task 6); upstream `TitleCard`, `SettingLine`, `Masonry`, `getSpotifyLogUrl`, `alertMessage`.
- Produces: `RadarSettings` default export rendering these `TitleCard`s inside `Masonry`:
  1. **Re-login hint** (only when `followScopeMissing`): text `Tunelore needs permission to read the artists you follow. Log in again to grant it.` and a button linking to `getSpotifyLogUrl()`.
  2. **Alert scope:** play threshold, window in days (number inputs; save on blur; show server 400 as `alertMessage` error `Invalid value`).
  3. **Notifications:** switches releases / concerts; ntfy URL and topic; "Enable push on this device" switch driven by `currentPushState()` (Review Focus 1–2: `ios-needs-home-screen` → iOS hint text, switch disabled; `unsupported` → `Not supported on this browser`, switch disabled; `denied` → `Notifications are blocked in the browser settings`); "Send test notification" button showing `Sent to ${push} device(s)${ntfy ? " and ntfy" : ""}`. Always show the iOS hint line under the push switch on iOS.
  4. **Concerts:** latitude, longitude, "Use my location" (`navigator.geolocation.getCurrentPosition`, fills lat/lon rounded to 4 decimals and saves; error → `alertMessage` `Could not read your location`), radius km, sync interval select (6/12/24/48/72/168 h labelled `6 hours` … `1 week`), fallback providers switch with helper `Ticketmaster and JamBase are used only when Eventim fails.`

- [ ] **Step 1: Implement; add tab and route.**
- [ ] **Step 2: Verify** — typecheck, lint, build. Manual: each field saves and survives reload; invalid interval cannot be chosen; push switch turns on and the test notification arrives on desktop.
- [ ] **Step 3: Commit** — `git commit -m "feat(client): Tunelore radar settings tab"`

---

### Task 8: Manual acceptance (spec §8 Client)

- [ ] **Step 1:** Run server (Plan 1 complete) and client against a local Mongo. Log in again; Spotify consent screen lists "View the artists you follow".
- [ ] **Step 2:** Trigger release and event syncs (temporarily set `RELEASE_CRON` to the next minute); confirm no notification arrives and `tl_alerts` holds only `baseline` entries.
- [ ] **Step 3:** Enable push on desktop and on the iPhone home-screen app; "Send test notification" arrives on both.
- [ ] **Step 4:** Open an artist with releases and concerts; the Radar card shows both lists.
- [ ] **Step 5:** Record results (pass/fail per step) in the PR description. No commit.

## Self-review notes

- Spec §5 Navigation → Task 3; Releases page → Task 3; Concerts page + shared title helper + `.ics` → Tasks 2, 4; Artist page → Task 5; Settings tab → Task 7; Theme rebrand → Task 1; §6 Client PWA → Tasks 1 (manifest), 6; §8 Client manual check → Task 8.
