# Weekly Playlist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild a private "Tunelore Weekly" Spotify playlist per user once a week from new releases, weekly top tracks and Last.fm recommendations with a local fallback.

**Architecture:** New module `apps/server/src/tunelore/weekly/` (pure mixer, Mongo/Spotify sources, Last.fm client, playlist writer, runner) driven by an hourly node-cron tick in `scheduler.ts`. Settings live in `TlSettings.weekly`; the client gets a "Weekly playlist" card on the Radar settings page.

**Tech Stack:** TypeScript, Express, Mongoose, zod, node-cron, Vitest + mongodb-memory-server + supertest (server), React + MUI + Vitest (client).

**Spec:** `docs/superpowers/specs/2026-10-05-weekly-playlist-design.md`

## Global Constraints

- Defaults: `enabled false`, `total 50`, `releasesCap 15`, `topCap 20`, `day 5`, `hour 6`, `playlistId null`, `lastBuiltAt null`.
- Validation: `total` integer 20–100; caps integers 0–100; `day` 0–6 (0 = Sunday); `hour` 0–23; `releasesCap + topCap > total` → HTTP 400.
- `playlistId` and `lastBuiltAt` are server-managed and must not be accepted by `settingsPatchSchema`.
- Playlist name `Tunelore Weekly`, private. Description format: `Updated Fri 10 Oct · 12 new · 20 top · 18 for you` (`for you` counts recommendation + fallback tracks).
- Windows: new releases and top = last 7 days; Last.fm seeds = top 5 artists of last 28 days; "played" exclusion = last 90 days; forgotten favourites = ≥3 plays in last 180 days and 0 in last 30; unplayed Radar tracks = Radar releases of last 90 days, max 2 per release.
- Last.fm: `artist.getSimilar` limit 10, `artist.getTopTracks` limit 10, ≥250 ms between requests, max 2 tracks per similar artist; any Last.fm error ends the Last.fm step.
- Spotify search: `type=track`, `limit=5`; exact normalized primary-artist match; prefer names without `live|remaster|remastered|acoustic|demo` unless the Last.fm title contains the word.
- Weekly tick: `"15 * * * *"`, lock name `Tunelore_WeeklyBuild`. Schedule uses server local time.
- Lint: run `oxfmt` only on Tunelore paths (`apps/server/src/tunelore`, `apps/server/test`, `apps/client/src/tunelore`); never reformat upstream files. `oxlint` runs on everything. pnpm setup: `export PATH=~/.local/bin:$PATH` (re-run `corepack enable --install-directory ~/.local/bin` if missing).
- Commits: plain `git commit` (global identity). Do not push until the whole plan is done; pushing to main triggers a release.
- Playlist item endpoints: use the same path family the existing `SpotifyAPI.handleAddIdsToPlaylist` uses (`/playlists/{id}/tracks`). If a manual run returns 403/404/410, check the current Spotify Web API reference for renamed playlist-item endpoints before changing anything else.

## Review Focus

1. **Settings saved before this feature** have no `weekly` section; `getSettings` must fill defaults (like it does for `releases`) or every weekly read crashes. → test in Task 1.
2. **Partial `PUT /settings` patches** (e.g. only `topCap`) must be checked against the stored `total`/`releasesCap`, not just the patch. → test in Task 1.
3. **A user who never had plays this week** (new account, holiday) must still get a playlist from releases + fallback, not an empty write. → test in Task 6.
4. **Tracks missing from `TrackModel`/`ArtistModel`** (play history references an id with no cached metadata) must be skipped, not crash the build. → test in Task 3.
5. **Two builds racing** ("Rebuild now" during the hourly tick) must not create two playlists; both go through the weekly lock. → test in Task 6.

## File Structure

| File | Responsibility |
|---|---|
| `apps/server/src/tunelore/models.ts` (modify) | `TlSettings.weekly` type + schema |
| `apps/server/src/tunelore/settings.ts` (modify) | defaults, patch schema, `weeklyCapsError`, `isWeeklyDue`, `setWeeklyState` |
| `apps/server/src/tunelore/env.ts` (modify) | `LASTFM_API_KEY` |
| `apps/server/src/tools/apis/spotifyApi.ts` (modify) | `albumTracks`, `searchTracks`, `createPrivatePlaylist`, `replacePlaylist`, `setPlaylistDescription` |
| `apps/server/src/tunelore/weekly/types.ts` | `WeeklyTrack`, `WeeklyCaps` (Task 2), `WeeklySpotify` (Task 6) |
| `apps/server/src/tunelore/weekly/normalize.ts` | `normalizeText`, `trackKey` |
| `apps/server/src/tunelore/weekly/mix.ts` | `mixWeekly` (pure) |
| `apps/server/src/tunelore/weekly/sources.ts` | `releaseTracks`, `topTracks`, `fallbackTracks`, `topArtistNames`, `playedSince` |
| `apps/server/src/tunelore/weekly/lastfm.ts` | `createLastfmClient`, `pickSpotifyMatch`, `similarTracks` |
| `apps/server/src/tunelore/weekly/playlist.ts` | `writeWeeklyPlaylist`, `weeklyDescription` |
| `apps/server/src/tunelore/weekly/run.ts` | `runWeeklyBuild`, `defaultWeeklyDeps` |
| `apps/server/src/tunelore/scheduler.ts` (modify) | weekly tick, `triggerWeeklyBuild` |
| `apps/server/src/tunelore/routes.ts` (modify) | caps check on `PUT /settings`, `POST /weekly/build` |
| `apps/client/src/tunelore/types.ts`, `api.ts` (modify) | weekly types, `buildWeekly()` |
| `apps/client/src/tunelore/weekly.ts` | `weeklyCapsError`, `spotifyPlaylistUrl` |
| `apps/client/src/tunelore/settings/WeeklyPlaylistCard.tsx` | the card |
| `apps/client/src/tunelore/settings/RadarSettings.tsx` (modify) | render the card |
| `README.md` (modify) | `LASTFM_API_KEY`, `TZ` |

Server tests go in `apps/server/test/tunelore/weekly/` (new folder) except settings/routes/scheduler tests, which extend the existing files. Run server tests with `pnpm --filter @your_spotify/server test -- <path>`.

---

### Task 1: Weekly settings, env and due check

**Files:**
- Modify: `apps/server/src/tunelore/models.ts` (`TlSettings` interface ~line 46, `settingsSchema` ~line 157)
- Modify: `apps/server/src/tunelore/settings.ts`
- Modify: `apps/server/src/tunelore/env.ts`
- Modify: `apps/server/src/tunelore/routes.ts` (`PUT /settings`)
- Test: `apps/server/test/tunelore/settings.test.ts`, `apps/server/test/tunelore/routes.test.ts`

**Interfaces:**
- Produces:
  - `TlSettings["weekly"]`: `{ enabled: boolean; total: number; releasesCap: number; topCap: number; day: number; hour: number; playlistId: string | null; lastBuiltAt: Date | null }`
  - `weeklyCapsError(w: { total: number; releasesCap: number; topCap: number }): string | null` (returns `"WEEKLY_CAPS_EXCEED_TOTAL"` or null)
  - `isWeeklyDue(w: Pick<TlSettings["weekly"], "enabled" | "day" | "hour" | "lastBuiltAt">, now: Date): boolean`
  - `weeklySlotAt(day: number, hour: number, now: Date): Date` (most recent slot ≤ now, local time)
  - `setWeeklyState(userId, fields: { playlistId?: string; lastBuiltAt?: Date }): Promise<void>`
  - `getTuneloreEnv().LASTFM_API_KEY?: string`

- [ ] **Step 1: Write failing tests in `settings.test.ts`**

```ts
describe("weekly settings", () => {
  it("defaults to off, Friday 06:00, 50/15/20", async () => {
    const s = await getSettings(new Types.ObjectId());
    expect(s.weekly).toEqual({ enabled: false, total: 50, releasesCap: 15, topCap: 20,
      day: 5, hour: 6, playlistId: null, lastBuiltAt: null });
  });
  it("fills weekly defaults for settings saved before it existed", async () => {
    // insert a raw SettingsModel doc without `weekly` via collection.insertOne, then getSettings
    expect(s.weekly.total).toBe(50);
  });
  it("patch schema rejects playlistId, lastBuiltAt, total 19/101, day 7, hour 24", () => { /* safeParse(...).success === false for each */ });
  it("weeklyCapsError flags caps above total", () => {
    expect(weeklyCapsError({ total: 30, releasesCap: 15, topCap: 20 })).toBe("WEEKLY_CAPS_EXCEED_TOTAL");
    expect(weeklyCapsError({ total: 35, releasesCap: 15, topCap: 20 })).toBeNull();
  });
});

describe("isWeeklyDue", () => {
  // Fri 2026-10-09 is a Friday. Use local-time Date constructors: new Date(2026, 9, 9, 6, 0).
  const w = { enabled: true, day: 5, hour: 6, lastBuiltAt: null };
  it("is due when never built", () => expect(isWeeklyDue(w, new Date(2026, 9, 9, 6, 15))).toBe(true));
  it("is not due when disabled", () => expect(isWeeklyDue({ ...w, enabled: false }, new Date(2026, 9, 9, 6, 15))).toBe(false));
  it("is not due when built after this week's slot", () =>
    expect(isWeeklyDue({ ...w, lastBuiltAt: new Date(2026, 9, 9, 6, 15) }, new Date(2026, 9, 9, 7, 15))).toBe(false));
  it("is due at the slot when built last week", () =>
    expect(isWeeklyDue({ ...w, lastBuiltAt: new Date(2026, 9, 2, 6, 15) }, new Date(2026, 9, 9, 6, 15))).toBe(true));
  it("is not due one hour before the slot", () =>
    expect(isWeeklyDue({ ...w, lastBuiltAt: new Date(2026, 9, 2, 6, 15) }, new Date(2026, 9, 9, 5, 15))).toBe(false));
  it("catches up a missed slot on Sunday", () =>
    expect(isWeeklyDue({ ...w, lastBuiltAt: new Date(2026, 9, 2, 6, 15) }, new Date(2026, 9, 11, 10, 15))).toBe(true));
  it("handles a Sunday slot", () =>
    expect(weeklySlotAt(0, 23, new Date(2026, 9, 9, 6, 0))).toEqual(new Date(2026, 9, 4, 23, 0)));
});
```

In `routes.test.ts`:

```ts
it("PUT /settings rejects caps above the stored total", async () => {
  // user with stored weekly.total 30; PUT { weekly: { topCap: 20 } } (releasesCap 15 stored)
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ code: "WEEKLY_CAPS_EXCEED_TOTAL" });
});
it("PUT /settings accepts a weekly patch within the total", async () => { /* { weekly: { enabled: true, topCap: 10 } } → 200, settings.weekly.topCap 10 */ });
```

- [ ] **Step 2: Run, verify they fail**

Run: `pnpm --filter @your_spotify/server test -- test/tunelore/settings.test.ts test/tunelore/routes.test.ts`
Expected: FAIL (`weekly` undefined, `isWeeklyDue` not exported).

- [ ] **Step 3: Implement**

- `models.ts`: add `weekly` to `TlSettings` and `settingsSchema` with the Global Constraints defaults (`lastBuiltAt`/`playlistId` default `null`).
- `settings.ts`: add `weekly` to `defaults()`; in `getSettings` fill `weekly: existing.weekly ?? <defaults>` next to `releases`; add `weekly: z.strictObject({ enabled, total, releasesCap, topCap, day, hour }).optional()` to `settingsPatchSchema` (all fields optional, ranges from Global Constraints); add `weeklyCapsError`, `weeklySlotAt`, `isWeeklyDue` (`enabled && (lastBuiltAt === null || lastBuiltAt < weeklySlotAt(day, hour, now))`), `setWeeklyState` (via `setFields` with `weekly.playlistId` / `weekly.lastBuiltAt`).
- `weeklySlotAt`: start from `now` at `hour:00:00.000` local, step back `(now.getDay() - day + 7) % 7` days; if result > now, subtract 7 days.
- `routes.ts` `PUT /settings`: after `validate`, if `patch.weekly`, merge `{ ...current.weekly, ...patch.weekly }` and call `weeklyCapsError`; on error respond `400 { code }` and return.
- `env.ts`: `LASTFM_API_KEY: process.env.LASTFM_API_KEY || undefined`.

- [ ] **Step 4: Run, verify they pass**

Run: same command. Expected: PASS. Also `pnpm --filter @your_spotify/server typecheck` passes.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/tunelore/{models,settings,env,routes}.ts apps/server/test/tunelore/{settings,routes}.test.ts
git commit -m "feat(weekly): add weekly playlist settings and schedule check"
```

---

### Task 2: Normalization and the mixer

**Files:**
- Create: `apps/server/src/tunelore/weekly/types.ts`, `normalize.ts`, `mix.ts`
- Test: `apps/server/test/tunelore/weekly/mix.test.ts`

**Interfaces:**
- Produces:
  - `type WeeklySource = "release" | "top" | "recommendation" | "fallback"`
  - `type WeeklyTrack = { id: string; uri: string; artistName: string; title: string; source: WeeklySource }`
  - `type WeeklyCaps = { total: number; releasesCap: number; topCap: number }`
  - `normalizeText(s: string): string` — lowercase, NFKD with combining marks removed, `(…)`/`[…]` groups and a trailing ` - …` suffix removed, non letter/number runs collapsed to one space, trimmed.
  - `trackKey(artistName: string, title: string): string` → `` `${normalizeText(artistName)}|${normalizeText(title)}` ``
  - `mixWeekly(sources: Record<WeeklySource, WeeklyTrack[]>, caps: WeeklyCaps): WeeklyTrack[]`

- [ ] **Step 1: Write failing tests**

```ts
it("normalizeText strips case, accents, brackets and dash suffixes", () => {
  expect(normalizeText("Beyoncé – Halo (Live) [2009 Remaster]")).toBe("beyonce halo");
  expect(normalizeText("Song - Remastered 2011")).toBe("song");
});
it("fills releases, top, recommendations, fallback in order up to total", () => {
  // 20 releases, 25 top, 30 recs, 10 fallback; caps 50/15/20 → 15 release, 20 top, 15 recommendation, 0 fallback
});
it("uses fallback when recommendations are short", () => { /* 15/20/5 recs/20 fallback → 10 fallback */ });
it("skips duplicates by id and by artist+title across sections", () => {
  // top contains release id; rec has same trackKey as a top track with different id → both skipped, next items used
});
it("respects caps of 0", () => { /* releasesCap 0 → no release tracks */ });
it("returns fewer than total when all sources are short", () => { /* 3 total tracks → length 3 */ });
```

- [ ] **Step 2: Run, verify fail** — `pnpm --filter @your_spotify/server test -- test/tunelore/weekly/mix.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement** `types.ts`, `normalize.ts`, `mix.ts`. `mixWeekly` keeps a `Set` of ids and a `Set` of `trackKey`s; a duplicate is skipped without counting against the cap.

- [ ] **Step 4: Run, verify pass** — same command → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(weekly): add track mixer"`

---

### Task 3: Mongo and Spotify sources

**Files:**
- Create: `apps/server/src/tunelore/weekly/sources.ts`
- Modify: `apps/server/src/tools/apis/spotifyApi.ts` (add `albumTracks`)
- Test: `apps/server/test/tunelore/weekly/sources.test.ts`

**Interfaces:**
- Consumes: `WeeklyTrack`, `trackKey` (Task 2); `WatchlistModel`, `watchedIds` (`watchlist.ts`); `ReleaseModel`, `InfosModel`, `TrackModel`, `ArtistModel`.
- Produces:
  - `SpotifyAPI.albumTracks(albumId: string): Promise<{ id: string; name: string; duration_ms: number; uri: string; artists: { id: string; name: string }[] }[]>` — `GET /albums/{id}/tracks?limit=50`.
  - `type Played = { ids: Set<string>; keys: Set<string> }`
  - `playedSince(userId: Types.ObjectId, days: number, now: Date): Promise<Played>`
  - `releaseTracks(userId, spotify: Pick<SpotifyAPI, "albumTracks">, now: Date, limit: number): Promise<WeeklyTrack[]>`
  - `pickReleaseTrack(release: { title: string }, tracks: AlbumTrack[]): AlbumTrack | undefined` (exported for tests)
  - `topTracks(userId, now: Date, limit: number): Promise<WeeklyTrack[]>`
  - `topArtistNames(userId, days: number, limit: number, now: Date): Promise<string[]>`
  - `fallbackTracks(userId, spotify: Pick<SpotifyAPI, "albumTracks">, now: Date, limit: number): Promise<WeeklyTrack[]>`

- [ ] **Step 1: Write failing tests** (use `useMemoryMongo`, `makeUser`, `releaseFixture`; insert `InfosModel`, `TrackModel`, `ArtistModel` docs directly; fake spotify `{ albumTracks: vi.fn() }`)

```ts
it("pickReleaseTrack prefers the title track, then first over 60 s, then first", () => {
  expect(pickReleaseTrack({ title: "Halo (Deluxe)" }, [intro30s, halo]).id).toBe(halo.id);
  expect(pickReleaseTrack({ title: "Album" }, [intro30s, song200s]).id).toBe(song200s.id);
  expect(pickReleaseTrack({ title: "Album" }, [intro30s]).id).toBe(intro30s.id);
});
it("releaseTracks returns one track per watched release of the last 7 days, newest first", () => {
  // watchlist [a]; releases a/2026-10-09, a/2026-10-05, a/2026-09-20, b/2026-10-09 (unwatched); now 2026-10-09
  // → 2 tracks, source "release", order 10-09 then 10-05
});
it("releaseTracks skips a release whose album tracks call fails", () => { /* albumTracks rejects once → other release still returned */ });
it("topTracks ranks by plays in the last 7 days, ties by latest play", () => { /* … source "top", uri spotify:track:<id> */ });
it("topTracks skips plays whose track or artist metadata is missing", () => {});
it("topTracks ignores blacklisted plays", () => { /* blacklistedBy: ["artist"] */ });
it("fallbackTracks lists forgotten favourites first, then unplayed Radar tracks (max 2 per release)", () => {
  // track X: 3 plays 60 days ago → included; track Y: 3 plays 10 days ago → excluded; track Z: 2 plays → excluded
});
it("playedSince returns ids and artist+title keys", () => {});
```

- [ ] **Step 2: Run, verify fail** — `pnpm --filter @your_spotify/server test -- test/tunelore/weekly/sources.test.ts` → FAIL.

- [ ] **Step 3: Implement** `albumTracks` and `sources.ts`.
  - Track metadata: `TrackModel.find({ id: { $in } })` for `name` + `artists[0]`, `ArtistModel.find({ id: { $in } })` for the name. Missing either → skip.
  - Exclude `blacklistedBy` plays from every aggregation (`blacklistedBy: { $exists: false }`).
  - `releaseTracks`: watchlist → `ReleaseModel.find({ artistId: { $in: watchedIds(wl) }, releaseDate: { $gte: <YYYY-MM-DD of now − 7 days> } }).sort({ releaseDate: -1 })`; per release call `albumTracks` in try/catch (log and skip), `pickReleaseTrack`, stop at `limit`.
  - `fallbackTracks`: forgotten favourites (aggregate 180 d with `$max played_at`, keep count ≥ 3 and latest < now − 30 d, sort count desc), then Radar releases of last 90 days excluding `playedSince(…, 3650)` ids, up to 2 per release in track order.

- [ ] **Step 4: Run, verify pass** — same command → PASS; typecheck passes.

- [ ] **Step 5: Commit** — `git commit -m "feat(weekly): add release, top and fallback sources"`

---

### Task 4: Last.fm recommendations

**Files:**
- Create: `apps/server/src/tunelore/weekly/lastfm.ts`
- Modify: `apps/server/src/tools/apis/spotifyApi.ts` (add `searchTracks`)
- Test: `apps/server/test/tunelore/weekly/lastfm.test.ts`

**Interfaces:**
- Consumes: `WeeklyTrack`, `trackKey`, `normalizeText` (Task 2); `Played` (Task 3).
- Produces:
  - `SpotifyAPI.searchTracks(title: string, artist: string): Promise<SpotifySearchTrack[]>` with `SpotifySearchTrack = { id: string; name: string; uri: string; artists: { id: string; name: string }[] }`; `GET /search?q=track:"…" artist:"…"&type=track&limit=5`; 404 → `[]`. The existing `search()` stays untouched.
  - `type LastfmClient = { similarArtists(artist: string): Promise<{ name: string; match: number }[]>; topTracks(artist: string): Promise<{ title: string; artist: string }[]> }`
  - `createLastfmClient(apiKey: string, opts?: { gapMs?: number; sleep?: (ms: number) => Promise<void> }): LastfmClient` — `https://ws.audioscrobbler.com/2.0/?method=…&artist=…&api_key=…&format=json&limit=10`, global `fetch`; JSON with an `error` field or non-2xx → throw `LastfmError(code)`.
  - `pickSpotifyMatch(lastfmTitle: string, artist: string, results: SpotifySearchTrack[]): SpotifySearchTrack | undefined`
  - `similarTracks(input: { seeds: string[]; played: Played; limit: number }, deps: { lastfm: LastfmClient; spotify: Pick<SpotifyAPI, "searchTracks"> }): Promise<WeeklyTrack[]>` — returns what it collected before an error (never throws for Last.fm errors).

- [ ] **Step 1: Write failing tests** (use `stubFetch`/`jsonResponse` from `../helpers` for the client; plain fakes for `similarTracks`)

```ts
it("client sends method, artist, key, json format and limit 10", async () => { /* inspect URL params */ });
it("client waits gapMs between requests", async () => { /* sleep spy called with ≥250 */ });
it("client throws LastfmError on error 29", async () => { /* jsonResponse({ error: 29, message: "Rate" }) */ });
it("pickSpotifyMatch requires the exact normalized primary artist", () => {});
it("pickSpotifyMatch prefers a studio version unless the title asks for live", () => {
  // results ["Song - Live", "Song"] → "Song"; lastfm title "Song (Live)" → "Song - Live"
});
it("similarTracks ranks similar artists by summed match and drops seeds", async () => {
  // seeds A,B; A→{C:0.9, B:0.8}, B→{D:0.5, C:0.3} → order C(1.2), D(0.5); B dropped
});
it("similarTracks keeps max 2 unplayed tracks per artist and skips played ids and keys", async () => {});
it("similarTracks returns tracks collected before a Last.fm error", async () => {});
it("similarTracks skips tracks without a Spotify match", async () => {});
```

- [ ] **Step 2: Run, verify fail** — `pnpm --filter @your_spotify/server test -- test/tunelore/weekly/lastfm.test.ts` → FAIL.

- [ ] **Step 3: Implement** `searchTracks` and `lastfm.ts`. Unwanted-version regex: `/\b(live|remaster(ed)?|acoustic|demo)\b/i`, applied to the Spotify name only when the Last.fm title does not match it. Every returned track has `source: "recommendation"`.

- [ ] **Step 4: Run, verify pass** — same command → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(weekly): add Last.fm recommendations"`

---

### Task 5: Playlist writer

**Files:**
- Create: `apps/server/src/tunelore/weekly/playlist.ts`
- Modify: `apps/server/src/tools/apis/spotifyApi.ts`
- Test: `apps/server/test/tunelore/weekly/playlist.test.ts`

**Interfaces:**
- Consumes: `WeeklyTrack` (Task 2); `setWeeklyState` (Task 1).
- Produces:
  - `SpotifyAPI.createPrivatePlaylist(name: string): Promise<string>` (`POST /me/playlists`, `public: false`, returns id)
  - `SpotifyAPI.replacePlaylist(id: string, uris: string[]): Promise<void>` (`PUT /playlists/{id}/tracks`, body `{ uris }`)
  - `SpotifyAPI.setPlaylistDescription(id: string, description: string): Promise<void>` (`PUT /playlists/{id}`)
  - `weeklyDescription(tracks: WeeklyTrack[], now: Date): string`
  - `writeWeeklyPlaylist(userId: Types.ObjectId, spotify: Pick<SpotifyAPI, "playlists" | "createPrivatePlaylist" | "replacePlaylist" | "setPlaylistDescription">, tracks: WeeklyTrack[], currentPlaylistId: string | null, now: Date): Promise<string>` — returns the playlist id used.

- [ ] **Step 1: Write failing tests**

```ts
it("weeklyDescription counts sections", () => {
  expect(weeklyDescription(tracks /* 12 release, 20 top, 10 rec, 8 fallback */, new Date(2026, 9, 9, 6)))
    .toBe("Updated Fri 9 Oct · 12 new · 20 top · 18 for you");
});
it("creates a private playlist on first build and stores its id", async () => {});
it("reuses the stored playlist when it is still in /me/playlists", async () => {});
it("recreates the playlist when the stored id is gone", async () => {});
it("replaces tracks with the given uris in order, then sets the description", async () => {});
it("throws without storing lastBuiltAt when replacePlaylist fails", async () => {});
it("throws on zero tracks without touching Spotify", async () => {});
```

- [ ] **Step 2: Run, verify fail** — `pnpm --filter @your_spotify/server test -- test/tunelore/weekly/playlist.test.ts` → FAIL.

- [ ] **Step 3: Implement.** Date part: `toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })` without commas. `writeWeeklyPlaylist` saves a new `playlistId` via `setWeeklyState` right after creating it (so a later failure does not orphan it); it does **not** set `lastBuiltAt` (Task 6 does).

- [ ] **Step 4: Run, verify pass** — same command → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(weekly): add playlist writer"`

---

### Task 6: Runner, scheduler tick and rebuild route

**Files:**
- Create: `apps/server/src/tunelore/weekly/run.ts`
- Modify: `apps/server/src/tunelore/scheduler.ts`, `apps/server/src/tunelore/routes.ts`
- Test: `apps/server/test/tunelore/weekly/run.test.ts`, extend `scheduler.test.ts`, `routes.test.ts`

**Interfaces:**
- Consumes: everything above; `runReleaseSync` (`releases.ts`); `getAllUsers`.
- Produces:
  - `types.ts`: `type WeeklySpotify = Pick<SpotifyAPI, "albumTracks" | "searchTracks" | "playlists" | "createPrivatePlaylist" | "replacePlaylist" | "setPlaylistDescription">`
  - `type WeeklyDeps = { spotifyFor(userId: string): WeeklySpotify; lastfm: LastfmClient | null; syncReleases(userId: Types.ObjectId): Promise<void>; now(): Date }`
  - `defaultWeeklyDeps(): WeeklyDeps` (Last.fm client only when `LASTFM_API_KEY` is set; `syncReleases` = `runReleaseSync({}, { userIds: [id] })`)
  - `runWeeklyBuild(deps: WeeklyDeps, options: { onlyDue: true } | { userIds: Types.ObjectId[] }): Promise<void>`
  - `scheduler.ts`: `triggerWeeklyBuild(userId?: Types.ObjectId): Promise<void>` (both tick and route go through one `withLock(new Lock("Tunelore_WeeklyBuild"), …)`); tick `cron.schedule("15 * * * *", …)` in `startTunelore`.
  - Route `POST /weekly/build` (logged) → `triggerWeeklyBuild(user._id).catch(log)`, `202`.

Per user, `runWeeklyBuild` does: `syncReleases` (catch + log) → `releaseTracks`, `topTracks`, `playedSince(90)` → if remaining slots and `lastfm`: `topArtistNames(28, 5)` + `similarTracks` (catch + log) → `fallbackTracks` for whatever is still missing → `mixWeekly` → `writeWeeklyPlaylist` → `setWeeklyState({ lastBuiltAt: now })`. Each source call is wrapped so its failure yields `[]`. Each user is in its own try/catch.

- [ ] **Step 1: Write failing tests** (`run.test.ts` with in-memory Mongo and fake deps)

```ts
it("onlyDue builds only enabled users whose slot passed", async () => {});
it("userIds builds even when not due and even when disabled", async () => {});
it("first build creates the playlist and sets lastBuiltAt", async () => {});
it("uses fallback when lastfm is null", async () => { /* no Last.fm calls; fallback tracks in playlist */ });
it("builds from releases and fallback for a user without plays this week", async () => {});
it("leaves lastBuiltAt unchanged when the Spotify write fails", async () => {});
it("one user's failure does not stop the next user", async () => {});
it("a release sync failure still builds from stored releases", async () => {});
```

In `scheduler.test.ts` (mock `../../src/tunelore/weekly/run`):

```ts
it("schedules the weekly tick at minute 15", async () => { /* cron.schedule called with "15 * * * *" */ });
it("a rebuild during a running weekly build is skipped, not run twice", async () => {});
```

In `routes.test.ts` (mock `triggerWeeklyBuild`): `POST /tunelore/weekly/build` → 202 and called with the user id; unauthenticated → 401.

- [ ] **Step 2: Run, verify fail** — `pnpm --filter @your_spotify/server test -- test/tunelore/weekly/run.test.ts test/tunelore/scheduler.test.ts test/tunelore/routes.test.ts` → FAIL.

- [ ] **Step 3: Implement** `run.ts`, scheduler changes, route.

- [ ] **Step 4: Run the full server suite** — `pnpm --filter @your_spotify/server test` and `pnpm --filter @your_spotify/server typecheck` → all PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(weekly): build the weekly playlist on schedule and on demand"`

---

### Task 7: Client card and docs

**Files:**
- Create: `apps/client/src/tunelore/weekly.ts`, `apps/client/src/tunelore/weekly.test.ts`, `apps/client/src/tunelore/settings/WeeklyPlaylistCard.tsx`
- Modify: `apps/client/src/tunelore/types.ts`, `apps/client/src/tunelore/api.ts`, `apps/client/src/tunelore/settings/RadarSettings.tsx`, `README.md`

**Interfaces:**
- Consumes: `GET/PUT /tunelore/settings` with `weekly`; `POST /tunelore/weekly/build`.
- Produces:
  - `types.ts`: `TlSettings.weekly` (dates as `string | null`), `SettingsPatch.weekly?: Partial<{ enabled: boolean; total: number; releasesCap: number; topCap: number; day: number; hour: number }>`
  - `api.ts`: `buildWeekly: (): Promise<{ data: void }> => axios.post("/tunelore/weekly/build")`
  - `weekly.ts`: `weeklyCapsError(w: { total: number; releasesCap: number; topCap: number }): string | null` (message `"New releases and top tracks together exceed the total"`), `spotifyPlaylistUrl(id: string): string` → `https://open.spotify.com/playlist/<id>`
  - `WeeklyPlaylistCard({ settings, save }: { settings: TlSettings["weekly"]; save: (patch: SettingsPatch) => Promise<boolean> })`

- [ ] **Step 1: Write failing test** `weekly.test.ts`

```ts
it("flags caps above total", () => {
  expect(weeklyCapsError({ total: 30, releasesCap: 15, topCap: 20 })).toBe("New releases and top tracks together exceed the total");
  expect(weeklyCapsError({ total: 50, releasesCap: 15, topCap: 20 })).toBeNull();
});
it("builds the Spotify playlist url", () => {
  expect(spotifyPlaylistUrl("abc")).toBe("https://open.spotify.com/playlist/abc");
});
```

- [ ] **Step 2: Run, verify fail** — `pnpm --filter @your_spotify/client test -- src/tunelore/weekly.test.ts` → FAIL.

- [ ] **Step 3: Implement** `weekly.ts`, types, api, card, and render `<WeeklyPlaylistCard settings={data.settings.weekly} save={save} />` as a new `TitleCard title="Weekly playlist"` inside RadarSettings' `Masonry` after "Alert scope". The card: `Switch` (enabled), the existing `NumberField` pattern for total / new releases / weekly top (show `weeklyCapsError` inline and skip saving while it is non-null), `Select` for weekday (Sunday…Saturday → 0…6) and hour (`00:00`…`23:00`), "Rebuild now" `Button` (disabled while pending; success → `alertMessage` "Rebuilding the weekly playlist"), "Open in Spotify" link when `playlistId`, "Last built <date>" when `lastBuiltAt`. Export `NumberField` from RadarSettings or move it to `settings/NumberField.tsx` if the import would be circular.

  README env table: `LASTFM_API_KEY` | no | Last.fm API key; enables recommendations in the weekly playlist. Add one sentence: the weekly playlist schedule uses the server timezone, set `TZ` on the server container.

- [ ] **Step 4: Verify**
  - `pnpm --filter @your_spotify/client test` → PASS
  - `pnpm --filter @your_spotify/client exec tsc --noEmit` (or the repo's client typecheck script) → PASS
  - From `apps/client`: `pnpm exec oxfmt -c ../dev/.oxfmtrc.json --check src/tunelore ../server/src/tunelore ../server/test` → clean; `oxlint` → clean.
  - Visual check of the card per the Tunelore visual-QA setup (mocked API, mobile + desktop screenshot).

- [ ] **Step 5: Commit** — `git commit -m "feat(weekly): add weekly playlist settings card"`

---

## Finish

- [ ] Full server and client suites green; oxfmt/oxlint clean on Tunelore paths.
- [ ] Push once (`git push`), which also ships the pending spec and CI-workflow commits; watch CI → Release → Docker with `gh run list --repo xinput/tunelore`; `git pull` afterwards for the bot bump.
