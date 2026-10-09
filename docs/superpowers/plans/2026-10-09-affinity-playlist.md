# Tunelore Affinity Playlist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store one private "Tunelore Anna x Ben" Spotify playlist per owner + user set, update it on demand from the Affinity page, and give it a fixed cover.

**Architecture:** New server module `apps/server/src/tunelore/affinity/` (pure helpers, Mongo store, Spotify write flow, build service) behind `/tunelore/affinity/playlists` routes. The write flow copies the Weekly v0.1.19 rule (stored id, recreate on 404) and the versioned cover upload. The client adds a save/update bar on the Affinity Songs result and a "Your affinity playlists" card on the Affinity page.

**Tech Stack:** Express + zod + mongoose (server), vitest + supertest + mongodb-memory-server (server tests), React + MUI + axios (client), vitest for pure client helpers.

**Spec:** `docs/superpowers/specs/2026-10-09-affinity-playlist-design.md`

## Global Constraints

- Playlist is private: create with `SpotifyAPI.createPrivatePlaylist`.
- Identity = `ownerId` + sorted user ids (owner included). Mode, interval and `nb` never create a second playlist.
- Updates are manual only. No scheduler changes.
- Write to the stored `playlistId`; create a new playlist only when none is stored or Spotify answers 404. No `playlist-read-private` scope.
- Name: `Tunelore ` + owner username, then others sorted by username (case-insensitive), joined with ` x `. 5+ users: first two names + ` +N`. Max 100 characters.
- Description: `Shared taste · <Average|Minima> · <interval label> · Updated <Fri 9 Oct>`.
- Interval presets (names exactly as the client sends them): `Today`, `This week`, `This month`, `This year`, `All`. Week starts Sunday (date-fns default the client uses). Computed in the server `TZ`.
- `nb`: integer 10–200, default 50.
- Cover: `apps/server/src/tunelore/affinity/cover.jpg`, 640×640 JPEG < 256 KB, `AFFINITY_COVER_VERSION = 1`. Upload failure is logged, never fails the write.
- Spotify errors on routes answer 400 `{ spotifyStatus }` (as `/tunelore/play`).
- Format only Tunelore paths with oxfmt, run from the app directory (see `CLAUDE.md`). Never bump versions by hand.

## Review Focus

1. **Same users, different order or owner not in the list** → must map to the same stored playlist (owner is always added, ids sorted). Test in Task 1 (`affinityKey`).
2. **A selected user id that no longer exists or is malformed** → 400, no Spotify call. Test in Task 4.
3. **Every top track is by an ignored artist, or no shared plays in the range** → 422 `{ reason: "no_tracks" }`, existing playlist untouched. Test in Task 3.
4. **Double click on Update** → second request answers 409 while the first runs; no duplicate playlist. Test in Task 4.
5. **Username with emoji/accents or very long names** → name is still ≤ 100 chars and valid. Test in Task 1.

---

## File Structure

| File | Responsibility |
|---|---|
| `apps/server/src/tunelore/affinity/naming.ts` | `affinityKey`, `affinityPlaylistName`, `affinityDescription`, `intervalLabel` (pure) |
| `apps/server/src/tunelore/affinity/interval.ts` | `AffinityInterval` type, `resolveInterval` (pure) |
| `apps/server/src/tunelore/models.ts` | add `AffinityPlaylist` interface, schema, `AffinityPlaylistModel` |
| `apps/server/src/tunelore/affinity/store.ts` | find/upsert/list/delete docs |
| `apps/server/src/tunelore/affinity/playlist.ts` | `writeAffinityPlaylist` (Spotify write, 404, cover) |
| `apps/server/src/tunelore/affinity/cover.jpg` | fixed cover |
| `apps/server/src/tunelore/affinity/build.ts` | `buildAffinityPlaylist` (tracks + ignored filter + write + store), in-flight guard |
| `apps/server/src/tunelore/routes.ts` | four routes |
| `apps/server/src/tools/apis/spotifyApi.ts` | `setPlaylistDetails`, `addTracksToPlaylist` |
| `apps/client/src/tunelore/affinity.ts` | pure client helpers |
| `apps/client/src/tunelore/api.ts`, `types.ts` | API calls, `AffinityPlaylist` type |
| `apps/client/src/tunelore/affinity/SaveAffinityBar.tsx` | button bar on Songs result |
| `apps/client/src/tunelore/affinity/AffinityPlaylistsCard.tsx` | list card on Affinity page |
| `apps/client/src/scenes/Collaborative/Affinity/Songs/Songs.tsx`, `Affinity.tsx` | mount the two components (minimal upstream edits) |
| `docs/covers/affinity.html` | cover source |

---

### Task 1: Pure naming and interval helpers

**Files:**
- Create: `apps/server/src/tunelore/affinity/naming.ts`, `apps/server/src/tunelore/affinity/interval.ts`
- Test: `apps/server/test/tunelore/affinity/naming.test.ts`, `apps/server/test/tunelore/affinity/interval.test.ts`

**Interfaces:**
- Produces:
  - `type AffinityInterval = { type: "preset"; name: "Today" | "This week" | "This month" | "This year" | "All" } | { type: "custom"; start: Date; end: Date }`
  - `resolveInterval(spec: AffinityInterval, firstListenedAt: Date[], now: Date): { start: Date; end: Date }`
  - `affinityKey(ownerId: string, userIds: string[]): { userIds: string[]; key: string }` — adds owner, dedupes, sorts, `key = userIds.join(",")`
  - `affinityPlaylistName(owner: string, others: string[]): string`
  - `intervalLabel(spec: AffinityInterval): string` — preset name, or `12 Mar – 4 Apr 2026` (en-GB, year once at end)
  - `affinityDescription(mode: CollaborativeMode, spec: AffinityInterval, now: Date): string`

- [ ] **Step 1: Write the failing tests**

```ts
// naming.test.ts
it("adds the owner, dedupes and sorts ids", () => {
  expect(affinityKey("b", ["c", "a", "c"])).toEqual({ userIds: ["a", "b", "c"], key: "a,b,c" });
  expect(affinityKey("b", ["b", "a"]).key).toBe(affinityKey("b", ["a"]).key);
});
it("names owner first, others by username", () => {
  expect(affinityPlaylistName("Alex", ["cleo", "Ben"])).toBe("Tunelore Alex x Ben x cleo");
});
it("shortens five or more users", () => {
  expect(affinityPlaylistName("A", ["B", "C", "D", "E"])).toBe("Tunelore A x B +3");
});
it("keeps names within 100 characters", () => {
  const n = affinityPlaylistName("x".repeat(80), ["y".repeat(80)]);
  expect([...n].length).toBeLessThanOrEqual(100);
  expect(n.startsWith("Tunelore ")).toBe(true);
});
it("does not split an emoji when cutting", () => {
  const n = affinityPlaylistName("🎧".repeat(60), ["Ben"]);
  expect(n).not.toMatch(/�|[\uD800-\uDBFF]$/);
});
it("describes mode, interval and date", () => {
  expect(affinityDescription(CollaborativeMode.AVERAGE, { type: "preset", name: "This month" }, new Date("2026-10-09T10:00:00Z")))
    .toBe("Shared taste · Average · This month · Updated Fri 9 Oct");
});
it("labels a custom range", () => {
  expect(intervalLabel({ type: "custom", start: new Date("2026-03-12"), end: new Date("2026-04-04") })).toBe("12 Mar – 4 Apr 2026");
});
```

```ts
// interval.test.ts — set process.env.TZ = "UTC" at the top of the file
const now = new Date("2026-10-09T15:30:00Z"); // Friday
it.each([
  ["Today", "2026-10-09T00:00:00.000Z"],
  ["This week", "2026-10-04T00:00:00.000Z"], // Sunday
  ["This month", "2026-10-01T00:00:00.000Z"],
  ["This year", "2026-01-01T00:00:00.000Z"],
])("%s starts at %s and ends now", (name, start) => {
  const r = resolveInterval({ type: "preset", name } as AffinityInterval, [], now);
  expect(r.start.toISOString()).toBe(start);
  expect(r.end).toEqual(now);
});
it("All starts at the earliest firstListenedAt", () => {
  const r = resolveInterval({ type: "preset", name: "All" }, [new Date("2022-05-01"), new Date("2020-01-02")], now);
  expect(r.start).toEqual(new Date("2020-01-02"));
});
it("custom passes its dates through", () => { /* start/end equal input */ });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd apps/server && pnpm exec vitest run test/tunelore/affinity`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement both files**

`resolveInterval` uses plain `Date` setters in local time (server `TZ`); no new dependency. `All` with an empty list falls back to `new Date(0)`. Name cutting works on code points (`[...s]`) and cuts the last name, never the `Tunelore ` prefix. Date text: `toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })` with commas removed, as `weeklyDescription` does.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd apps/server && pnpm exec vitest run test/tunelore/affinity`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/tunelore/affinity apps/server/test/tunelore/affinity
git commit -m "feat(server): affinity playlist naming and interval helpers"
```

---

### Task 2: Model, store and Spotify API additions

**Files:**
- Modify: `apps/server/src/tunelore/models.ts` (interface, schema, model, add to `tuneloreModels`)
- Create: `apps/server/src/tunelore/affinity/store.ts`
- Modify: `apps/server/src/tools/apis/spotifyApi.ts` (after `setPlaylistDescription`)
- Test: `apps/server/test/tunelore/affinity/store.test.ts`

**Interfaces:**
- Consumes: `AffinityInterval` (Task 1).
- Produces:
  - `interface AffinityPlaylist { _id: Types.ObjectId; ownerId: Types.ObjectId; userIds: Types.ObjectId[]; key: string; playlistId: string | null; name: string; interval: AffinityInterval; mode: CollaborativeMode; nb: number; coverVersion: number | null; lastBuiltAt: Date | null; lastTrackCount: number; createdAt: Date }`
  - `AffinityPlaylistModel` → collection `tl_affinity_playlists`, unique index `{ ownerId: 1, key: 1 }`. `interval` stored as `Schema.Types.Mixed`.
  - `store.ts`: `findAffinityByKey(ownerId, key)`, `findAffinityById(ownerId, id: string)` (returns null for another owner's or malformed id), `upsertAffinitySettings(ownerId, { userIds, key, interval, mode, nb }): Promise<AffinityPlaylist>`, `setAffinityState(id, patch: Partial<Pick<AffinityPlaylist, "playlistId" | "name" | "coverVersion" | "lastBuiltAt" | "lastTrackCount">>)`, `listAffinityPlaylists(ownerId)` (sorted `lastBuiltAt` desc), `deleteAffinityPlaylist(ownerId, id): Promise<boolean>`.
  - `SpotifyAPI.setPlaylistDetails(id: string, details: { name?: string; description?: string }): Promise<void>` — `PUT /playlists/{id}` with the given fields. Keep `setPlaylistDescription` as a one-line wrapper so Weekly stays unchanged.
  - `SpotifyAPI.addTracksToPlaylist(id: string, uris: string[]): Promise<void>` — `POST /playlists/{id}/items` in chunks of 100 (uris, not ids).

- [ ] **Step 1: Write failing store tests** (use `useMemoryMongo`, `makeUser`)
  - `upsertAffinitySettings` twice with the same key → one document, second call's `mode`/`nb`/`interval` win, `playlistId` kept.
  - Same `key` for two different owners → two documents.
  - `findAffinityById` with another owner's id → `null`; with `"not-an-id"` → `null` (no throw).
  - `deleteAffinityPlaylist` returns `true` once, then `false`.
  - `listAffinityPlaylists` returns only the owner's docs, newest `lastBuiltAt` first.

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/server && pnpm exec vitest run test/tunelore/affinity/store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement model, store and the two `SpotifyAPI` methods**

- [ ] **Step 4: Run store tests and the existing Weekly playlist tests**

Run: `cd apps/server && pnpm exec vitest run test/tunelore/affinity test/tunelore/weekly/playlist.test.ts test/tunelore/models.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(server): affinity playlist model, store and Spotify helpers"
```
(add the new files explicitly before committing)

---

### Task 3: Write flow, cover and build service

**Files:**
- Create: `apps/server/src/tunelore/affinity/playlist.ts`, `apps/server/src/tunelore/affinity/build.ts`, `apps/server/src/tunelore/affinity/cover.jpg`, `docs/covers/affinity.html`
- Test: `apps/server/test/tunelore/affinity/playlist.test.ts`, `apps/server/test/tunelore/affinity/build.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers, Task 2 store and `SpotifyAPI` methods, `getCollaborativeBestSongs` (`database/queries/collaborative.ts`), `ignoredArtists` (`tunelore/untracked.ts`).
- Produces:
  - `AFFINITY_COVER_VERSION = 1`
  - `type AffinityPlaylistApi = Pick<SpotifyAPI, "createPrivatePlaylist" | "replacePlaylist" | "addTracksToPlaylist" | "setPlaylistDetails" | "setPlaylistCover">`
  - `writeAffinityPlaylist(doc: AffinityPlaylist, spotify: AffinityPlaylistApi, uris: string[], name: string, description: string): Promise<string>` — returns the playlist id used.
  - `class NoTracksError extends Error`, `class BuildRunningError extends Error`
  - `buildAffinityPlaylist(owner: User, input: { userIds: string[]; interval: AffinityInterval; mode: CollaborativeMode; nb: number }, spotify: AffinityPlaylistApi, now?: Date): Promise<AffinityPlaylist>`

- [ ] **Step 1: Write failing `playlist.test.ts`** (mock `AffinityPlaylistApi` with `vi.fn()`, as `weekly/playlist.test.ts` does; store calls go to memory Mongo)
  - no stored id → `createPrivatePlaylist(name)` called once; returned id stored via `setAffinityState` before tracks are written.
  - stored id → `createPrivatePlaylist` not called; `replacePlaylist(storedId, uris)`.
  - `replacePlaylist` rejects `new HttpError(404, …)` for a stored id → one new playlist, retry succeeds, new id stored.
  - `replacePlaylist` rejects 500 → rethrows, no new playlist.
  - 230 uris → `replacePlaylist` with the first 100, then `addTracksToPlaylist` with the remaining 130.
  - `setPlaylistDetails(id, { name, description })` called after tracks.
  - cover: uploaded when `coverVersion !== 1`, then `coverVersion` stored as 1; skipped when already 1; `setPlaylistCover` rejecting 403 → `logger.warn`, function still resolves.

- [ ] **Step 2: Write failing `build.test.ts`** (memory Mongo; `makeUser`, `knownTrack`, `playTrack` from helpers)
  - two users who both played tracks t1–t3 in October 2026 → doc saved with `lastTrackCount: 3`, `lastBuiltAt: now`, name `Tunelore <owner> x <other>`, uris `spotify:track:t1…` in ranking order.
  - a track whose primary artist is in the owner's ignored list (`untrackArtist`) is left out, and `nb` is still met when enough other tracks exist (query asks `nb + 50`).
  - all shared tracks ignored, or no shared plays → throws `NoTracksError`; `replacePlaylist` never called; an existing doc's `playlistId` unchanged.
  - second call with the same owner + key while the first is pending → throws `BuildRunningError`.
  - same user set passed in a different order → same doc `_id` as the first build.

- [ ] **Step 3: Run to verify failure**

Run: `cd apps/server && pnpm exec vitest run test/tunelore/affinity`
Expected: FAIL in the two new files.

- [ ] **Step 4: Implement**

`playlist.ts` follows `weekly/playlist.ts` (copy its 404 and cover structure; cover via `import cover from "./cover.jpg?inline"`). `build.ts`:
1. `affinityKey(owner._id, input.userIds)`; in-flight guard is a module-level `Set<string>` of `${ownerId}:${key}` (single server process), cleared in `finally`.
2. Load the users (`UserModel.find({ _id: { $in } })`) for usernames and `firstListenedAt`; `resolveInterval`.
3. `getCollaborativeBestSongs(ids, start, end, mode, nb + 50)`, drop rows where `ignored.ids.has(row.artist.id)`, slice to `nb`. Empty → `NoTracksError`.
4. `upsertAffinitySettings`, then `writeAffinityPlaylist`, then `setAffinityState({ name, lastBuiltAt: now, lastTrackCount })`. Return the fresh doc.

Cover: copy the rendered draft from the concept session (`/tmp/claude-1000/-home-claude-projects/8b18f365-9274-402d-af19-6df710216d98/scratchpad/affinity-cover.jpg`, 48 KB; shown at (link removed)) to `affinity/cover.jpg`, and its HTML (`affinity-cover.html` in the same folder) to `docs/covers/affinity.html` with the emblem as a relative path `../../apps/client/public/brand/emblem.png` instead of base64. Add a comment at the top of the HTML with the render command (playwright-core 1.47.2 + @sparticuz/chromium 131.0.1, 640×640, JPEG quality 88).

- [ ] **Step 5: Run to verify pass**

Run: `cd apps/server && pnpm exec vitest run test/tunelore/affinity`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/tunelore/affinity apps/server/test/tunelore/affinity docs/covers
git commit -m "feat(server): build and write affinity playlists with cover"
```

---

### Task 4: Routes

**Files:**
- Modify: `apps/server/src/tunelore/routes.ts`
- Test: `apps/server/test/tunelore/affinity/routes.test.ts` (setup copied from `test/tunelore/routes.test.ts`: logger mock, `useMemoryMongo`, `authCookie`, `vi.spyOn(SpotifyAPI.prototype, …)`)

**Interfaces:**
- Consumes: Task 2 store, Task 3 `buildAffinityPlaylist`, `NoTracksError`, `BuildRunningError`; `affinityAllowed`, `logged`, `withHttpClient`, `validate`.
- Produces (JSON, ids as strings, usernames resolved):
  - `GET /tunelore/affinity/playlists` → `AffinityPlaylistDto[]` where `AffinityPlaylistDto = { id, playlistId, name, users: { id, username }[], interval, mode, nb, lastBuiltAt, lastTrackCount }`
  - `POST /tunelore/affinity/playlists` body `{ userIds: string[] (1–20), interval, mode, nb? }` → 200 `AffinityPlaylistDto`
  - `POST /tunelore/affinity/playlists/:id/build` → 200 `AffinityPlaylistDto` (uses stored settings)
  - `DELETE /tunelore/affinity/playlists/:id` → 204, or 404
  - Errors: unknown/malformed user id 400; `NoTracksError` 422 `{ reason: "no_tracks" }`; `BuildRunningError` 409; `HttpError` 400 `{ spotifyStatus }`; affinity disabled globally → existing `AffinityNotAllowedError` response.

zod: `interval` = discriminated union on `type`; custom `start`/`end` via `z.coerce.date()`, `start < end`. `nb` = `z.number().int().min(10).max(200).default(50)`. `mode` = `z.nativeEnum(CollaborativeMode)`.

- [ ] **Step 1: Write failing route tests**
  - POST creates: `createPrivatePlaylist` spied → `"pl1"`, other Spotify methods resolve; response `playlistId: "pl1"`, `name` `Tunelore user1 x user2`.
  - POST again with ids reversed → same `id`, `createPrivatePlaylist` called once in total.
  - POST with `userIds: ["000000000000000000000000"]` → 400; with `["nope"]` → 400; no Spotify call.
  - POST with no shared plays → 422 `{ reason: "no_tracks" }`.
  - two concurrent POSTs (first held open by a pending `replacePlaylist` promise) → one 200, one 409.
  - `replacePlaylist` rejects `HttpError(403)` → 400 `{ spotifyStatus: 403 }`.
  - `/:id/build` for another user's doc → 404.
  - DELETE → 204, then GET lists nothing; no Spotify call.
  - `allowAffinity: false` in global preferences → request rejected like `/spotify/playlist/create` with affinity.

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/server && pnpm exec vitest run test/tunelore/affinity/routes.test.ts`
Expected: FAIL (404s).

- [ ] **Step 3: Implement the routes** in `routes.ts` next to the weekly route, with a local `toDto(doc, usersById)` helper.

- [ ] **Step 4: Run the full server suite and checks**

Run (repo root, PATH as in `CLAUDE.md`):
```bash
pnpm --filter @your_spotify/server typecheck && pnpm --filter @your_spotify/server test
cd apps/server && pnpm exec oxlint -c ../dev/.oxlintrc.json . && pnpm exec oxfmt -c ../dev/.oxfmtrc.json --check src/tunelore test
```
Expected: all green.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(server): affinity playlist routes"
```

---

### Task 5: Client

**Files:**
- Create: `apps/client/src/tunelore/affinity.ts`, `apps/client/src/tunelore/affinity.test.ts`, `apps/client/src/tunelore/affinity/SaveAffinityBar.tsx`, `apps/client/src/tunelore/affinity/AffinityPlaylistsCard.tsx`, `apps/client/src/tunelore/affinity/index.module.css`
- Modify: `apps/client/src/tunelore/api.ts`, `apps/client/src/tunelore/types.ts`, `apps/client/src/scenes/Collaborative/Affinity/Songs/Songs.tsx`, `apps/client/src/scenes/Collaborative/Affinity/Affinity.tsx`

**Interfaces:**
- Consumes: Task 4 routes and `AffinityPlaylistDto`.
- Produces:
  - `types.ts`: `AffinityPlaylist` (= DTO), `AffinityIntervalBody`.
  - `api.ts` (tunelore `api` object): `affinityPlaylists()`, `saveAffinityPlaylist(body)`, `buildAffinityPlaylist(id)`, `forgetAffinityPlaylist(id)`.
  - `affinity.ts`: `affinityKey(ownerId: string, ids: string[]): string` (same rule as server), `findStored(list: AffinityPlaylist[], ownerId: string, ids: string[]): AffinityPlaylist | undefined`, `intervalBodyFromQuery(query: URLSearchParams): AffinityIntervalBody` (reads `AFFINITY_PREFIX` keys; preset name, or custom start/end), `affinityErrorMessage(e: unknown): string`.

Copy (exact):
- Save button: `Save as Tunelore playlist`; update button: `Update "<name>"`; secondary: existing `AddToPlaylist`.
- Hint before first save: `<name preview> · private`. After: `Updated <relative time>`.
- Custom interval note: `Custom dates stay fixed on update.`
- Success: `Playlist updated · <n> tracks`.
- Errors: 422 → `No shared songs in this period`; 409 → `This playlist is already updating`; 400 with `spotifyStatus` 403 → `Spotify refused the change. Try Settings → Account → Relog.`; other → `Could not update the playlist`.
- Card title `Your affinity playlists`; row actions `Update`, `Open`, `Forget`; forget dialog text `Tunelore stops updating this playlist. It stays in Spotify.`

- [ ] **Step 1: Write failing `affinity.test.ts`**
  - `affinityKey("b", ["c","a","b"]) === "a,b,c"`.
  - `findStored` finds a playlist for ids in any order, not for a subset.
  - `intervalBodyFromQuery` with `${AFFINITY_PREFIX}name=This month` → `{ type: "preset", name: "This month" }`; with custom type/start/end → custom with ISO strings.
  - `affinityErrorMessage` maps 422, 409, 400+403 and an unknown error to the copy above.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @your_spotify/client test`
Expected: FAIL in `affinity.test.ts`.

- [ ] **Step 3: Implement helpers, API, types, then the two components**

- `SaveAffinityBar` props: `{ ownerId: string; userIds: string[]; mode: CollaborativeMode; usernames: string[] }`. Loads the list once, shows Save or Update + `Open in Spotify` (`spotifyPlaylistUrl` from `tunelore/weekly.ts`) + `AddToPlaylist` (moved from `Songs.tsx`). Disabled while a request runs. Feedback via `alertMessage` as in `WeeklyPlaylistCard`.
- `AffinityPlaylistsCard`: hidden when empty; rows per spec §6.2; stacks at ≤ 900px. Forget uses an MUI `Dialog`.
- `Songs.tsx`: replace the `AddToPlaylist` block with `<SaveAffinityBar … />`. `Affinity.tsx`: render `<AffinityPlaylistsCard />` below the form. Do not reformat these upstream files.

- [ ] **Step 4: Run client checks**

```bash
pnpm --filter @your_spotify/client typecheck && pnpm --filter @your_spotify/client test && pnpm --filter @your_spotify/client build
cd apps/client && pnpm exec oxlint -c ../dev/.oxlintrc.json . && pnpm exec oxfmt -c ../dev/.oxfmtrc.json --check src/tunelore public/sw.js
```
Expected: all green.

- [ ] **Step 5: Visual check**

Run the client locally (as in the Almanac/Tunelore visual QA flow), open Affinity → Songs at 390px and 1280px width; screenshot both states (Save, Update) and the card.

- [ ] **Step 6: Commit**

```bash
git add apps/client/src/tunelore apps/client/src/scenes/Collaborative/Affinity
git commit -m "feat(client): save and update affinity playlists"
```

---

### Task 6: Docs and spec sync

**Files:**
- Modify: `README.md` (features: Affinity playlist, one paragraph), `docs/superpowers/specs/2026-10-09-affinity-playlist-design.md` (lock → in-memory guard; Weekly cover source not recreated)

- [ ] **Step 1: Update README and spec**
- [ ] **Step 2: Run all checks from `CLAUDE.md`** — expected all green.
- [ ] **Step 3: Commit**

```bash
git add README.md docs/superpowers
git commit -m "docs: affinity playlist"
```

Push to `main` only after the maintainer confirms; the release runs automatically.
