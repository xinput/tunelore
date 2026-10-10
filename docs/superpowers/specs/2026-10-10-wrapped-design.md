# Tunelore Wrapped — Design Spec

Date: 2026-10-10
Status: implemented on branch `feat/wrapped`
Mockup: (link removed)

## 1. Goal

A yearly story of the user's own listening, like Spotify Wrapped:

- Full-screen story in Tunelore with 8 slides, tap or swipe to move on.
- Each slide can be shared as a 1080×1920 PNG (Instagram Story size).
- Any year with plays can be opened at any time. The current year shows
  as "so far".
- "Save playlist" writes the year's top songs to a private Spotify
  playlist, updated in place on later saves.

Only for the logged-in user. No shared or "blend" recap.

Success means:

- Opening Wrapped for a past year shows the same figures every time and
  loads from cache after the first visit.
- A shared image looks like the slide on screen, with real album and
  artist images, at 1080×1920.
- On a phone the share button opens the system share sheet (Instagram
  is one target). On desktop it downloads the PNG.

## 2. Decisions

| Topic | Decision |
|---|---|
| Period | Calendar year in the user's timezone (`user.settings.timezone`, else `TIMEZONE`). Current year: 1 Jan until now, labelled "so far". |
| Availability | Any time, every year from the user's first play to now. |
| Ranking | By play count (like Spotify Wrapped), not by the user's count/duration setting. |
| Filters | Upstream blacklist applies (`basicMatch`). Tunelore's ignored artists are dropped from the playlist only, like Affinity. |
| Image export | In the browser with `modern-screenshot@4.7.0` (`domToPng`), same component as on screen, scale 3. |
| Sharing | Web Share API with files when `navigator.canShare({ files })` is true, else download. |
| Playlist | Private, name `Tunelore Top <year>`, top 50 songs, one fixed cover for all years, stored id like Affinity. |
| Slides | Intro, Minutes, Top artist, Top songs, When you listen, Discovery, Song era, Summary. No genres, no weekday slide, no top album slide. |

Spotify's image CDN (`i.scdn.co`) answers `access-control-allow-origin: *`
(checked 2026-10-10), so images can be drawn into the PNG when loaded
with `crossOrigin="anonymous"`.

## 3. Slides and data

All figures come from one server response (section 4). A slide whose data
is missing is left out of the story, never shown empty.

| # | Slide | Content | Hidden when |
|---|---|---|---|
| 1 | Intro | Year, "Wrapped, the Tunelore way.", username, date range ("1 Jan – 31 Dec" or "1 Jan – 10 Oct, so far") | never |
| 2 | Minutes | Total minutes, "X days and Y hours", bar per month, change vs previous year in % | comparison line hidden when the previous year has no plays |
| 3 | Top artist | Image, name, plays, minutes, peak month | never (a year with plays has a top artist) |
| 4 | Top songs | Top 5 with cover, artist, plays; line "You played <#1> N times." | never |
| 5 | When you listen | Label from peak hour, peak hour, share of plays from 20:00 to 03:59, 24 hour bars, busiest month with minutes | never |
| 6 | Discovery | Distinct artists, artists new this year, best new find (most played new artist, first play date, plays this year) | "new" figures hidden in the user's first year of data (everything is new then); best new find hidden when no new artist |
| 7 | Song era | Top decade, average release year, decade bars, share of plays released in this year | hidden when no played album has a usable release year |
| 8 | Summary | Top artist image, top 5 artists, top 5 songs, minutes, distinct artists, username | never |

Peak hour labels: 05–10 "Early bird", 11–16 "Daytime listener",
17–21 "Evening listener", 22–04 "Night owl".

Duration text: minutes are `Math.round(totalMs / 60000)`; "X days and Y
hours" from total hours, "Y hours" when under one day.

Release years below 1900 or above the Wrapped year are ignored (Spotify
stores `0000` for some albums). Decades: `2020s`, `2010s`, `2000s`,
`1990s`, everything older as `older`.

## 4. Server

### 4.1 Module `apps/server/src/tunelore/wrapped/`

- `period.ts` — `yearRange(year, timezone, now) → { start, end, partial }`.
  `end` is 1 Jan of the next year, or `now` for the current year.
  `availableYears(firstListenedAt, timezone, now) → number[]` (newest
  first).
- `queries.ts` — aggregations on `InfosModel`, each starting with
  `basicMatch(user._id, start, end)`:
  - `totals` — play count, total ms, ms per month (12 values, user
    timezone).
  - `topArtists(nb)`, `topSongs(nb)` — by count, with ms; joined with
    artist/track/album for name and image (smallest image ≥ 300 px, else
    the largest).
  - `peakMonthOf(artistId)` for the top artist.
  - `hours` — ms per hour (24 values, user timezone) and play count per
    hour.
  - `discovery` — distinct primary artists in the year; for those, the
    first play over all time (`played_at < end`); new = first play ≥
    `start`; best new find = new artist with most plays in the year.
  - `era` — plays per album joined with `albums.release_date`, grouped
    by decade; average release year; share released in `year`.
- `build.ts` — `buildWrapped(user, year, now) → WrappedData`: runs the
  queries, computes labels and hides nothing (hiding is the client's
  job, from nullable fields).
- `cache.ts` — collection `tl_wrapped` `{ userId, year, version,
  playCount, data, computedAt }`, unique `{ userId: 1, year: 1 }`. A
  cached entry is used when `version === WRAPPED_DATA_VERSION` and:
  - past year: `playCount` equals the current play count of that year
    (an import into an old year makes it stale);
  - current year: `computedAt` is less than 6 hours old.
- `playlist.ts` — `buildWrappedPlaylist(user, year, spotify, now)`:
  top 50 songs of the year, minus ignored artists (query `nb + 50`, cut
  to 50), written through the shared stored-playlist flow (4.3).
  Description: `Your top songs of 2026 · Updated Sat 10 Oct`.
- `cover.jpg` — fixed 640×640 cover "Top Songs" in the Weekly/Affinity
  style, source in `docs/covers/wrapped.html`. `WRAPPED_COVER_VERSION = 1`.

`WrappedData` (also the client type):

```ts
interface WrappedData {
  year: number;
  partial: boolean;            // current year
  start: string; end: string;  // ISO
  firstYear: boolean;          // year of the user's first play
  totalMs: number; totalPlays: number;
  monthMs: number[];           // 12
  previousYearMs: number | null;
  topArtists: { id: string; name: string; imageUrl: string | null; plays: number; ms: number }[]; // ≤ 5
  topArtistPeakMonth: number;  // 1–12
  topSongs: { id: string; name: string; artistName: string; imageUrl: string | null; plays: number }[]; // ≤ 5
  hourMs: number[];            // 24
  peakHour: number;            // 0–23, by ms
  lateShare: number;           // 0–1, plays 20:00–03:59
  distinctArtists: number;
  newArtists: number | null;   // null in the first year
  bestNewFind: { id: string; name: string; imageUrl: string | null; firstPlayedAt: string; plays: number } | null;
  era: { decades: { label: string; share: number }[]; averageYear: number; shareThisYear: number } | null;
}
```

### 4.2 Routes

Under `/tunelore/wrapped`, all `logged`:

| Method | Path | Result |
|---|---|---|
| `GET` | `/years` | `{ years: number[], current: number }` |
| `GET` | `/:year` | `WrappedData`; 400 for a non-integer year; 422 `{ reason: "no_plays" }` for a year without plays |
| `GET` | `/:year/playlist` | Stored playlist for that year or `null` |
| `POST` | `/:year/playlist` | Build or update the playlist (`withHttpClient`); 422 `no_plays`, 409 while one runs, 400 `{ spotifyStatus }` on Spotify errors |

### 4.3 Shared stored-playlist flow

Affinity's `writeAffinityPlaylist` already does what Wrapped needs (stored
id, recreate on 404, >100 tracks, name and description, versioned cover,
library save from v0.1.27). Move it to
`apps/server/src/tunelore/playlists/stored.ts` as
`writeStoredPlaylist(state, saveState, spotify, uris, opts)` with
`opts = { name, description, coverBase64, coverVersion, logTag }`.
Affinity calls it unchanged in behaviour (its tests stay green); Wrapped
uses it too. Weekly keeps its own flow.

Wrapped playlist state: collection `tl_wrapped_playlists` `{ userId,
year, playlistId, coverVersion, lastBuiltAt, lastTrackCount }`, unique
`{ userId: 1, year: 1 }`.

## 5. Client

`apps/client/src/tunelore/wrapped/`:

- Route `/wrapped` (current year) and `/wrapped/:year`, inside
  `PrivateRoute`. Nav item "Wrapped" in "Listening", mobile `more`.
- Home: a card "Your 2026 so far" (Jan–Nov) or "Your 2026 Wrapped is
  ready" (December), button "Open". Hidden when the current year has no
  plays.
- `WrappedPage` — loads `/years` and `/:year`; year chip opens a menu of
  years; empty year shows "No plays recorded in 2026"; errors use the
  Tunelore error style.
- `StoryPlayer` — full screen (fixed overlay, safe areas respected),
  progress segments, tap right half / left half or swipe for next /
  previous, arrow buttons on desktop, pause button, auto-advance every
  7 s, paused while a share runs; no auto-advance with
  `prefers-reduced-motion`. Close returns to the previous page.
- Slides — one component per slide, laid out at a fixed 360×640 box and
  scaled with CSS `transform` to fit the screen. Images use
  `crossOrigin="anonymous"`; a missing image shows the gradient tile
  from the mockup.
- `share.ts` — `exportSlide(node) → Blob` with `domToPng(node, {
  width: 360, height: 640, scale: 3 })` after `document.fonts.ready`;
  `shareOrDownload(blob, fileName)`: `navigator.share({ files })` when
  `canShare`, else an `<a download>`. File name
  `tunelore-wrapped-2026-3-top-artist.png`. A user-cancelled share
  (`AbortError`) is silent; other failures show a snackbar.
- Bottom bar: "Share" (current slide) and "Save playlist" / "Update
  playlist" plus "Open in Spotify" once stored, with the same snackbar
  copy as Affinity.
- `wrapped.ts` — pure helpers: `peakLabel`, `durationText`,
  `slideList(data)` (which slides show), `shareFileName`,
  `rangeLabel`.

Look: the mockup — dark radial teal background, Manrope numbers in the
teal→blue gradient, Inter text, Tunelore wordmark on every slide.

## 6. Tests

- Server, mongodb-memory-server:
  - `period.test.ts`: year bounds in `Europe/Berlin` and `UTC`, current
    year ends at `now`, available years.
  - `queries.test.ts`: fixtures across 31 Dec / 1 Jan in the user's
    timezone; top lists by count with tie order; blacklisted plays
    excluded; discovery new vs old artists; era ignores `0000` and
    future years; empty year.
  - `cache.test.ts`: past year reused, recomputed after an extra play in
    that year or a version bump; current year reused under 6 h,
    recomputed after.
  - `playlist.test.ts` / route tests: 50-song cap, ignored artists
    dropped, 422 on an empty year, 409 while running, stored id reused.
  - Affinity tests stay green after the move to `playlists/stored.ts`.
- Client (Vitest, pure): `peakLabel` boundaries, `durationText`,
  `slideList` hiding rules, `shareFileName`, `rangeLabel`.
- Visual check: local screenshots of all slides at phone and desktop
  width and one exported PNG, before merge.

## 7. Out of scope

- Shared recap with other users, public share page.
- Genres, weekday slide, top album slide, mood/"personality" from audio
  features.
- Video export, server-side rendering.
- A per-year cover image (one fixed cover).
- Notifications when Wrapped is "ready".

## 8. Risks

- Large histories: discovery scans all of the user's plays before `end`.
  Past years are cached; the current year at most every 6 hours.
- `modern-screenshot` and fonts: Manrope/Inter come from `@fontsource`
  in the bundle; export waits for `document.fonts.ready`. Checked in the
  visual check.
- iOS Safari supports sharing files; desktop Firefox does not, which
  falls back to download.
- Spotify could stop sending CORS headers for images; the slide then
  shows the gradient tile instead of failing the export.
