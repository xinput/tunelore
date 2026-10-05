# Tunelore Weekly Playlist — Design Spec

Date: 2026-10-05
Status: draft, awaiting review

## 1. Goal

Give each user a private Spotify playlist, "Tunelore Weekly", that Tunelore
rebuilds once a week with about 50 tracks:

1. New releases of the week from the user's Radar artists.
2. The user's most played tracks of the week.
3. Recommendations that fill the remaining slots.

Success means:

- With the feature on, the playlist is replaced every week at the configured
  day and hour (default Friday 06:00, server time) without user action.
- The playlist keeps its Spotify ID and link across weeks.
- The build still produces a playlist when Last.fm is not configured or fails.
- "Rebuild now" in Settings rebuilds the playlist on demand.

## 2. Decisions taken during brainstorming

| Topic | Decision |
|---|---|
| Recommendation source | Last.fm `artist.getSimilar` first; fallback to the user's own data (forgotten favourites, unplayed Radar tracks). Spotify `/recommendations` and related-artists are closed to development-mode apps since November 2024. |
| Split of the 50 tracks | Configurable caps, filled in order. Defaults: total 50, new releases 15, weekly top 20, recommendations fill the rest. |
| Playlist lifecycle | One private playlist per user, tracks replaced each week. No archive. |
| Schedule | Configurable weekday and hour, default Friday 06:00 server time, plus "Rebuild now". "This week" means the last 7 days. |
| Architecture | New module `apps/server/src/tunelore/weekly/` with an hourly tick, like the release and event syncs. |
| Last.fm key | Server-wide `LASTFM_API_KEY` env var, like `TICKETMASTER_API_KEY`. |
| Opt-in | Off by default per user. |

## 3. Existing pieces reused

- OAuth scopes already include `playlist-modify-private` and
  `playlist-modify-public` (`tools/oauth/credentials.ts`). No re-login needed.
- `SpotifyAPI` (`tools/apis/spotifyApi.ts`) has `playlists()`,
  `createPlaylist()` and `addToPlaylist()`. A replace call is added.
- The `Release` model holds Radar releases (albums, singles, EPs).
- `InfosModel` holds the play history (`owner`, `played_at`, track `id`,
  `primaryArtistId`).
- `runReleaseSync({}, { userIds })` syncs one user's releases on demand.
- `scheduler.ts` provides `Lock` and `withLock` for hourly ticks.
- `TlSettings` and `PUT /settings` hold per-user Tunelore settings.

## 4. Module layout

```
apps/server/src/tunelore/weekly/
  sources.ts    releaseTracks(), topTracks(), fallbackTracks()
  lastfm.ts     similarTracks()  (Last.fm client + Spotify search matching)
  mix.ts        mixWeekly()      (pure: caps, dedupe, order)
  playlist.ts   writeWeeklyPlaylist()  (ensure playlist, replace tracks, description)
  run.ts        runWeeklyBuild(deps, options)
```

`run.ts` takes a `WeeklyDeps` object (Spotify client factory, Last.fm client,
clock) so tests can pass fakes, following the `ReleaseSyncDeps` pattern.

A candidate track has this shape:

```ts
type WeeklyTrack = {
  id: string;        // Spotify track id
  uri: string;       // spotify:track:...
  artistName: string;
  title: string;
  source: "release" | "top" | "recommendation" | "fallback";
};
```

## 5. Sources

### 5.1 New releases (`releaseTracks`)

- Before reading releases, run `runReleaseSync({}, { userIds: [userId] })`
  so Friday releases are present even if the user's release interval is 24 h
  or longer. A failure here is logged and the stored releases are used.
- Select `Release` documents for the user's Radar artists (same filter as
  `releaseFeed()` behind `GET /releases`) with `releaseDate` within the last 7 days, newest first.
- One track per release. Fetch the release's tracks
  (`GET /albums/{id}/tracks`) and pick:
  1. the track whose normalized name equals the normalized release title
     (title track), else
  2. the first track longer than 60 s, else
  3. the first track.
- Stop when `releasesCap` tracks are collected.

### 5.2 Weekly top (`topTracks`)

- Aggregate `InfosModel` for the user with `played_at` in the last 7 days,
  grouped by track id: play count and latest `played_at`.
- Sort by count descending, then latest play descending.
- Take up to `topCap` tracks.

### 5.3 Recommendations (`similarTracks`, Last.fm)

Used only when `LASTFM_API_KEY` is set.

1. Seeds: the user's top 5 primary artists by plays in the last 28 days.
2. For each seed, call `artist.getSimilar` (limit 10). Sum the `match` score
   per similar artist across seeds. Drop the seeds themselves.
3. Walk similar artists by score descending. For each, call
   `artist.getTopTracks` (limit 10) and keep at most 2 tracks that the user
   has not played in the last 90 days (by Spotify id after matching, and by
   normalized artist + title).
4. Match each kept track on Spotify with `GET /search`
   (`track:"<title>" artist:"<artist>"`, type `track`, limit 5). Accept only
   results whose primary artist name matches exactly after normalization.
   Prefer a result whose name does not contain "live", "remaster",
   "remastered", "acoustic" or "demo" (case-insensitive, unless the Last.fm
   title contains it). Unmatched tracks are skipped.
5. Stop when the remaining slots are filled.

Requests to Last.fm are sequential with a minimum gap of 250 ms. Last.fm
error responses (including code 29, rate limit) end the Last.fm step; the
build continues with the fallback.

### 5.4 Fallback (`fallbackTracks`)

Used when Last.fm is not configured, fails, or leaves slots empty. In order:

1. Forgotten favourites: tracks with at least 3 plays in the last 180 days and
   no play in the last 30 days, sorted by play count descending.
2. Unplayed Radar tracks: tracks from Radar releases of the last 90 days that
   the user has never played, newest release first, at most 2 per release.

## 6. Mixing (`mixWeekly`)

Pure function:

```ts
mixWeekly(
  { releases, top, recommendations, fallback }: Record<..., WeeklyTrack[]>,
  { total, releasesCap, topCap }: WeeklyCaps,
): WeeklyTrack[]
```

- Take up to `releasesCap` from releases, then up to `topCap` from top, then
  fill up to `total` from recommendations, then from fallback.
- Skip a track whose id, or whose normalized artist + title, is already in the
  result.
- Order in the playlist: releases, then top, then recommendations, then
  fallback.
- If all sources together are short of `total`, return what there is.

## 7. Playlist writer (`writeWeeklyPlaylist`)

1. If `settings.weekly.playlistId` is set and the id is in the user's
   `/me/playlists` list, reuse it. Otherwise create a private playlist named
   "Tunelore Weekly" and save its id.
2. Replace all tracks with `PUT /playlists/{id}/tracks` and body
   `{ uris }` (at most 100, so one call). New `SpotifyAPI.replacePlaylist()`.
3. Update the description with `PUT /playlists/{id}`, for example
   "Updated Fri 10 Oct · 12 new · 20 top · 18 for you".
4. Save `lastBuiltAt = now` only after steps 2 and 3 succeed.

An empty result (0 tracks) does not touch the playlist and does not set
`lastBuiltAt`; the error is logged.

## 8. Scheduling

- New tick in `scheduler.ts`: `WEEKLY_TICK = "15 * * * *"` with its own
  `Lock("Tunelore_WeeklyBuild")` and `withLock`.
- `runWeeklyBuild(deps, { onlyDue: true })` builds for every user with
  `weekly.enabled` for whom `isWeeklyDue(settings.weekly, now)` is true.
- `isWeeklyDue` (in `settings.ts`, next to `isIntervalDue`): compute the most
  recent slot at or before `now` for `day` and `hour` in server local time.
  Due when `lastBuiltAt` is null or earlier than that slot. A missed slot
  (server down) is caught up on the next tick.
- Each user's build runs in its own try/catch; one failure does not stop the
  others.
- The timezone is the server's (`TZ` on the container).

## 9. Settings and routes

`TlSettings.weekly`:

| Field | Type | Default | Validation |
|---|---|---|---|
| `enabled` | boolean | `false` | |
| `total` | number | `50` | integer 20–100 |
| `releasesCap` | number | `15` | integer 0–100 |
| `topCap` | number | `20` | integer 0–100 |
| `day` | number | `5` | integer 0–6 (0 = Sunday) |
| `hour` | number | `6` | integer 0–23 |
| `playlistId` | string \| null | `null` | server-managed, not writable via `PUT /settings` |
| `lastBuiltAt` | Date \| null | `null` | server-managed, not writable via `PUT /settings` |

`PUT /settings` rejects `releasesCap + topCap > total` with 400.

Routes:

- `POST /weekly/build` (logged): runs `runWeeklyBuild` for the current user,
  ignoring the schedule, behind the weekly lock. Responds 202 at once, like
  `POST /sync`.
- `GET /settings` returns `weekly` including `playlistId` and `lastBuiltAt`;
  the client builds the Spotify link from the id.

## 10. Client

New "Weekly playlist" card in `apps/client/src/tunelore/settings`:

- Toggle (enabled).
- Number inputs: total, new releases cap, weekly top cap. Inline error when
  the caps exceed the total.
- Weekday select and hour select.
- "Rebuild now" button (`POST /weekly/build`), disabled while the request is
  in flight.
- "Open in Spotify" link when `playlistId` is set, and "Last built <date>".

The card uses the existing settings components and design tokens.

## 11. Configuration and docs

- `tunelore/env.ts`: add `LASTFM_API_KEY?: string`.
- README environment table: add `LASTFM_API_KEY` (optional; enables Last.fm
  recommendations) and a note that the weekly schedule uses the container's
  `TZ`.

## 12. Testing

Server (Vitest, `apps/server/test/tunelore/weekly/`):

- `mix`: caps respected, fill order, dedupe by id and by artist + title,
  short sources, caps of 0.
- `isWeeklyDue`: before and after the slot, `lastBuiltAt` null, catch-up after
  a missed slot, week boundary, Sunday slot.
- Release track pick: title track, first track over 60 s, first track.
- Last.fm step: score summing across seeds, seeds dropped, played tracks
  skipped, max 2 per artist, Spotify match prefers non-live/remaster, exact
  artist match required, Last.fm error falls back.
- `runWeeklyBuild` with fakes: first build creates the playlist; second build
  reuses it; deleted playlist is recreated; missing key uses fallback;
  Spotify write failure leaves `lastBuiltAt` unchanged; one user's failure
  does not stop another's.
- `PUT /settings` validation: caps exceeding total rejected; `playlistId`
  and `lastBuiltAt` not writable.

Client (Vitest): the settings form validation (caps vs total).

## 13. Out of scope

- Archiving previous weeks.
- Per-user timezones.
- Interleaving or shuffling the sections.
- Spotify `/recommendations`, related artists and audio features.
- Notifications when the playlist is rebuilt.
