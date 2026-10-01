# Tunelore Server (Plan 1 of 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port Spotinews' release and concert alerting into `apps/server` as per-user Tunelore modules, driven by listening history, fully covered by vitest.

**Architecture:** All new server code lives in `apps/server/src/tunelore/`. Upstream files get only the hook-in edits listed in spec section 2 (plus one `export` keyword in `tools/lock.ts`). Sync functions take their external dependencies (Spotify client factory, notifier, clock) as an optional `deps` argument, so tests inject fakes instead of mocking modules. Outbound HTTP to Eventim, Ticketmaster, JamBase and ntfy uses global `fetch`, stubbed in tests with `vi.stubGlobal`.

**Tech Stack:** TypeScript, Express 5, Mongoose 9, zod 4, `node-cron`, `web-push`, vitest, `mongodb-memory-server`, `supertest`.

**Spec:** `docs/superpowers/specs/2026-10-01-tunelore-merge-design.md`

**Plan series:** Plan 1 server (this file) → Plan 2 client (`2026-10-01-tunelore-client.md`) → Plan 3 delivery (`2026-10-01-tunelore-delivery.md`). Plan 2 consumes the HTTP API defined in Task 11 of this plan.

## Global Constraints

- New collections use the prefix `tl_`. Upstream `User` schema and `database/Models.ts` are not changed.
- Upstream files may receive hook-in edits only: `app.ts`, `bin/www.ts`, `tools/oauth/credentials.ts`, `tools/apis/spotifyApi.ts`, `package.json`, plus `export` on the `Lock` class in `tools/lock.ts`.
- Alert scope defaults: `playThreshold` 20, `windowDays` 180. Only `primaryArtistId` counts as a play.
- EP rule: Spotify `album_type === "single"` and `total_tracks > 2` gives `type: "ep"`.
- `intervalHours` is one of 6, 12, 24, 48, 72, 168.
- JamBase limit: 990 requests per billing period; the period starts on the 28th of a month.
- Burst limit: more than 5 new alerts for one user in one sync give one summary notification ("7 new releases" / "7 new concerts").
- `RELEASE_CRON` default `0 8 * * *`. Event sync tick is hourly.
- Every `/tunelore/*` route is behind upstream `logged` middleware. Settings input is validated with zod.
- External services are never called in tests.
- Display strings in server code say "Tunelore", never "SpotiNews".
- Commits: `git -c user.name=xinput -c user.email=xinput@proton.me commit …`. Never bump versions by hand.

## Decisions this plan adds to the spec

The spec leaves these open; the plan fixes them so tasks agree:

1. `tl_watchlists` also stores `names: Record<artistId, artistName>`. Event search is by artist name, and followed artists may have no document in upstream `artists`.
2. `tl_global` also stores `releasesCheckedAt: Date | null`. It is the release lookback ("as in Spotinews"): fetch albums with `release_date >= releasesCheckedAt` as `YYYY-MM-DD`, or 3 months back when null.
3. When `notify.releases` (or `notify.events`) is off, new items are still written to the ledger as `notified`, but nothing is sent. Turning the switch on later does not flood old items.
4. A user without `events.lat`/`events.lon` is skipped by the event sync (logged at info), and `lastSyncAt` is not set.
5. Events store `datetime` as a local `YYYY-MM-DDTHH:mm:ss` string (as in Spotinews). "Upcoming" means `datetime.slice(0,10) >= today (YYYY-MM-DD)`.
6. Festival grouping for display stays on the server (`GET /tunelore/events`), as in Spotinews. The title rule helper lives in the client (Plan 2).
7. Events from Eventim and JamBase get the `artistId` of the watched artist that was searched. Ticketmaster events get the `artistId` of the watched artist whose name matched.
8. Web-push VAPID subject: `CLIENT_ENDPOINT` origin when it starts with `https://`, else `mailto:tunelore@localhost`.
9. Upstream `PlayButton` plays one track by ID (`/spotify/play` builds `spotify:track:…`), so it cannot start an album. Tunelore adds `SpotifyAPI.playContext(contextUri)` (`PUT /me/player/play` with `{ context_uri }`) and `POST /tunelore/play`. The client release card reuses the `PlayButton` look, not its thunk.
10. Push payload JSON shape (consumed by `sw.js` in Plan 2): `{ title: string, body: string, image?: string, url?: string, uri?: string, tag: string }`. Click opens `uri ?? url`.

## Review Focus

1. **Non-ASCII text in ntfy headers** (en dash in "Artist – Title", umlauts, emoji in artist names): `fetch` rejects header values outside Latin-1. Expect the `Title` header to be RFC 2047 encoded (`=?UTF-8?B?…?=`) so the notification arrives intact. Test in Task 9.
2. **User without a concert location**: event sync must skip that user without provider calls and without a crash. Test in Task 10.
3. **Events without venue coordinates** (Eventim sometimes omits geo): excluded from the user's radius feed and never notified, not treated as distance 0. Test in Task 7.
4. **Artist both followed and above the play threshold**: one ledger entry, one notification, reasons `{ followed: true, plays: N }`. Test in Task 8.
5. **Ledger insert meets an existing entry** (retry after crash, overlapping manual run): duplicate-key errors are ignored, the other entries are still written, nothing is sent twice. Test in Task 6.

---

## File Structure

```
apps/server/
  vitest.config.ts                      test env vars, test file glob
  test/tunelore/helpers.ts              memory Mongo lifecycle, makeUser(), authCookie(), fetch stub helpers
  test/tunelore/*.test.ts               one file per module below
  src/tunelore/
    env.ts                              Tunelore env vars (own zod validators)
    models.ts                           all tl_* schemas, models and TS types
    settings.ts                         get-or-create settings, zod patch schema, apply patch
    playCounts.ts                       play-count aggregation over upstream infos
    watchlist.ts                        rebuild watchlist (followed + played), 403 fallback
    alerts.ts                           ledger + baseline + delivery orchestration
    releases.ts                         album mapping, release upsert, runReleaseSync()
    events/geo.ts                       haversineKm, withinRadius
    events/eventim.ts                   Eventim fetch + match + tribute filter + normalize
    events/ticketmaster.ts              Ticketmaster geo fetch + name filter
    events/jambase.ts                   JamBase fetch + quota in tl_global
    events/dedupe.ts                    deduplicateEvents
    events/group.ts                     groupEventsForDisplay
    events/sync.ts                      runEventSync(), syncUserEvents()
    notifications.ts                    VAPID, payload builders, push + ntfy, burst summary
    scheduler.ts                        node-cron jobs with locks
    routes.ts                           /tunelore router
```

---

### Task 1: Test harness, dependencies and models

**Files:**
- Modify: `apps/server/package.json` (deps + `"test": "vitest run"` script)
- Create: `apps/server/vitest.config.ts`, `apps/server/test/tunelore/helpers.ts`
- Create: `apps/server/src/tunelore/env.ts`, `apps/server/src/tunelore/models.ts`
- Test: `apps/server/test/tunelore/models.test.ts`

**Interfaces:**
- Produces (`models.ts`):
  - Types: `ReleaseType = "album" | "single" | "ep"`, `Release`, `TlEvent` (provider `"eventim" | "ticketmaster" | "jambase"`), `TlGlobal`, `TlSettings`, `Watchlist`, `Alert` (`kind: AlertKind = "release" | "event"`, `status: "notified" | "baseline"`), `PushSubscription`. Field names exactly as spec section 3, plus `Watchlist.names` and `TlGlobal.releasesCheckedAt` (decisions 1, 2). `TlGlobal` fields: `vapidPublicKey`, `vapidPrivateKey`, `jambasePeriod: string | null`, `jambaseCount: number`, `releasesCheckedAt: Date | null`.
  - Models: `ReleaseModel` (`tl_releases`), `EventModel` (`tl_events`), `GlobalModel` (`tl_global`), `SettingsModel` (`tl_settings`), `WatchlistModel` (`tl_watchlists`), `AlertModel` (`tl_alerts`), `PushSubscriptionModel` (`tl_push_subscriptions`). Pass the collection name explicitly as the third `model()` argument.
  - `getGlobal(): Promise<TlGlobal & Document>` — get-or-create the single document.
  - Indexes: unique `id` on releases and events; unique `userId` on settings and watchlists; unique `(userId, kind, itemId)` on alerts; unique `endpoint` on push subscriptions.
- Produces (`env.ts`): `tuneloreEnv: { RELEASE_CRON: string; TICKETMASTER_API_KEY?: string; JAMBASE_API_KEY?: string; EVENTS_DEFAULT_RADIUS_KM: number }`, read lazily through `getTuneloreEnv()` so tests can set `process.env` first. Defaults: `RELEASE_CRON` `0 8 * * *`, `EVENTS_DEFAULT_RADIUS_KM` 65.
- Produces (`test/tunelore/helpers.ts`):
  - `useMemoryMongo(): void` — call at the top of a test file; registers `beforeAll` (start `MongoMemoryServer`, `mongoose.connect`), `beforeEach` (delete all documents in all collections, then `syncIndexes()` on every Tunelore model), `afterAll` (disconnect, stop).
  - `makeUser(overrides?: Partial<User>): Promise<User>` — creates an upstream `UserModel` document with a unique `username` and `spotifyId`.
  - `addPlays(userId, artistId, count, playedAt: Date): Promise<void>` — inserts `InfosModel` documents with `primaryArtistId = artistId`, `artistIds = [artistId]`.
  - `stubFetch(handler: (url: URL, init?: RequestInit) => Response | Promise<Response>): Mock` — `vi.stubGlobal("fetch", …)`.
  - `jsonResponse(body: unknown, status = 200): Response`.

- [ ] **Step 1: Install toolchain and dependencies**

Run from repo root: `corepack enable && pnpm install`, then
`pnpm --filter @your_spotify/server add web-push node-cron` and
`pnpm --filter @your_spotify/server add -D vitest mongodb-memory-server supertest @types/supertest @types/web-push`.
(`node-cron` v4 ships its own types; add `@types/node-cron` only if `tsc` asks for it.)
Add script `"test": "vitest run"` to `apps/server/package.json`.
Expected: `pnpm-lock.yaml` updated, install exits 0.

- [ ] **Step 2: Write `vitest.config.ts`**

`test.include: ["test/**/*.test.ts"]`, `test.env` sets `CLIENT_ENDPOINT=http://localhost:3000`, `API_ENDPOINT=http://localhost:8080`, `SPOTIFY_PUBLIC=test`, `SPOTIFY_SECRET=test`, `LOG_LEVEL=error`. `testTimeout: 30000`, `hookTimeout: 120000` (first `mongod` download).

- [ ] **Step 3: Write the failing test** `test/tunelore/models.test.ts`

```ts
useMemoryMongo();

it("rejects a second alert for the same user, kind and item", async () => {
  const userId = new Types.ObjectId();
  await AlertModel.create({ userId, kind: "release", itemId: "a1", status: "notified", at: new Date() });
  await expect(
    AlertModel.create({ userId, kind: "release", itemId: "a1", status: "baseline", at: new Date() }),
  ).rejects.toThrow(/E11000/);
});

it("allows the same alert for two users", async () => {
  for (const userId of [new Types.ObjectId(), new Types.ObjectId()]) {
    await AlertModel.create({ userId, kind: "release", itemId: "a1", status: "notified", at: new Date() });
  }
  expect(await AlertModel.countDocuments()).toBe(2);
});

it("getGlobal creates one document and returns it on later calls", async () => {
  const a = await getGlobal();
  const b = await getGlobal();
  expect(a._id.toString()).toBe(b._id.toString());
  expect(a.jambaseCount).toBe(0);
  expect(await GlobalModel.countDocuments()).toBe(1);
});

it("uses tl_ collection names", () => {
  expect(ReleaseModel.collection.name).toBe("tl_releases");
  expect(AlertModel.collection.name).toBe("tl_alerts");
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `pnpm --filter @your_spotify/server test -- models`
Expected: FAIL, cannot resolve `../../src/tunelore/models`.

- [ ] **Step 5: Implement `env.ts`, `models.ts` and `helpers.ts` per the Interfaces block**

- [ ] **Step 6: Run tests and typecheck**

Run: `pnpm --filter @your_spotify/server test -- models && pnpm --filter @your_spotify/server typecheck`
Expected: 4 tests PASS; `tsc` exits 0.

- [ ] **Step 7: Commit**

```bash
git add apps/server/package.json pnpm-lock.yaml apps/server/vitest.config.ts apps/server/test apps/server/src/tunelore
git commit -m "feat(server): add Tunelore models and vitest harness"
```

---

### Task 2: Per-user settings

**Files:**
- Create: `apps/server/src/tunelore/settings.ts`
- Test: `apps/server/test/tunelore/settings.test.ts`

**Interfaces:**
- Consumes: `SettingsModel`, `getTuneloreEnv()` (Task 1).
- Produces:
  - `getSettings(userId: Types.ObjectId | string): Promise<TlSettings>` — get-or-create with defaults: `ntfy {url: null, topic: null}`, `notify {releases: true, events: true}`, `events {lat: null, lon: null, radiusKm: EVENTS_DEFAULT_RADIUS_KM, intervalHours: 24, fallbackProviders: false, lastSyncAt: null}`, `scope {playThreshold: 20, windowDays: 180}`, `baselineAt {releases: null, events: null}`.
  - `settingsPatchSchema` (zod): every user-editable field optional and nested as in the model; `ntfy.url` is `z.url()` or `null`; `ntfy.topic` matches `/^[A-Za-z0-9_-]{1,64}$/` or `null`; `lat` in [-90, 90]; `lon` in [-180, 180]; `radiusKm` in [1, 500]; `intervalHours` is `z.union` of literals 6/12/24/48/72/168; `playThreshold` int in [1, 10000]; `windowDays` int in [1, 3650]. `baselineAt` and `events.lastSyncAt` are not in the schema (server-owned).
  - `SettingsPatch = z.infer<typeof settingsPatchSchema>`
  - `updateSettings(userId, patch: SettingsPatch): Promise<TlSettings>` — deep-merges only given keys (dot-path `$set`).
  - `setBaseline(userId, kind: AlertKind, at: Date): Promise<void>`; `setEventsSyncedAt(userId, at: Date): Promise<void>`.

- [ ] **Step 1: Write the failing tests**

```ts
useMemoryMongo();

it("creates defaults on first read", async () => {
  const s = await getSettings(new Types.ObjectId());
  expect(s.scope).toEqual({ playThreshold: 20, windowDays: 180 });
  expect(s.events.intervalHours).toBe(24);
  expect(s.events.radiusKm).toBe(65);
  expect(s.baselineAt).toEqual({ releases: null, events: null });
});

it("partial update keeps other fields", async () => {
  const id = new Types.ObjectId();
  await updateSettings(id, { ntfy: { topic: "abc" } });
  await updateSettings(id, { scope: { windowDays: 30 } });
  const s = await getSettings(id);
  expect(s.ntfy.topic).toBe("abc");
  expect(s.scope).toEqual({ playThreshold: 20, windowDays: 30 });
});

it.each([
  [{ events: { intervalHours: 5 } }],
  [{ events: { lat: 91 } }],
  [{ scope: { playThreshold: 0 } }],
  [{ ntfy: { url: "not a url" } }],
  [{ baselineAt: { releases: null } }],
])("schema rejects %j", (input) => {
  expect(settingsPatchSchema.strict().safeParse(input).success).toBe(false);
});
```

For the last case, make nested objects strict too (`z.strictObject`), so unknown and server-owned keys fail.

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- settings`, expected: module not found.
- [ ] **Step 3: Implement `settings.ts` per Interfaces.**
- [ ] **Step 4: Run to verify PASS** — same command, all tests pass.
- [ ] **Step 5: Commit** — `git commit -m "feat(server): add Tunelore per-user settings"`

---

### Task 3: Play counts and watchlist

**Files:**
- Create: `apps/server/src/tunelore/playCounts.ts`, `apps/server/src/tunelore/watchlist.ts`
- Modify: `apps/server/src/tools/apis/spotifyApi.ts` (add `followedArtists()` only; `artistAlbums` comes in Task 5)
- Modify: `apps/server/src/tools/oauth/credentials.ts` (append `"user-follow-read"` to scopes)
- Test: `apps/server/test/tunelore/watchlist.test.ts`

**Interfaces:**
- Consumes: `getSettings` (Task 2), `WatchlistModel` (Task 1), upstream `InfosModel`, `ArtistModel`, `HttpError`.
- Produces:
  - `SpotifyAPI.followedArtists(): Promise<SpotifyArtist[]>` — pages through `/me/following?type=artist&limit=50` following `artists.next`. Throws upstream `HttpError` unchanged (status 403 when the scope is missing).
  - `getPlayCounts(userId: Types.ObjectId, windowDays: number, now = new Date()): Promise<Map<string, number>>` — aggregate `infos` with `owner = userId`, `played_at >= now - windowDays*86400000`, group by `primaryArtistId`.
  - `type FollowSource = Pick<SpotifyAPI, "followedArtists">`
  - `rebuildWatchlist(userId: Types.ObjectId, spotify: FollowSource, now = new Date()): Promise<Watchlist>` — followed = Spotify result; played = artist IDs with count `>= playThreshold`; `names` from followed artists, then upstream `ArtistModel` for played IDs not yet named; on `HttpError` with status 403: `logger.warn`, `followScopeMissing: true`, followed = `[]`; other errors propagate. Upserts and returns the document.
  - `watchedIds(w: Watchlist): string[]` — deduplicated union.

- [ ] **Step 1: Write the failing tests**

```ts
useMemoryMongo();
const NOW = new Date("2026-10-01T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const follows = (...artists: { id: string; name: string }[]) =>
  ({ followedArtists: async () => artists }) as unknown as FollowSource;

it("combines followed artists and played artists above the threshold", async () => {
  const u = await makeUser();
  await addPlays(u._id, "played20", 20, daysAgo(10));
  await addPlays(u._id, "played19", 19, daysAgo(10));
  const w = await rebuildWatchlist(u._id, follows({ id: "f1", name: "F One" }), NOW);
  expect(w.followedIds).toEqual(["f1"]);
  expect(w.playedIds).toEqual(["played20"]);
  expect(w.names.f1).toBe("F One");
  expect(w.followScopeMissing).toBe(false);
});

it("ignores plays outside the window", async () => {
  const u = await makeUser();
  await addPlays(u._id, "old", 25, daysAgo(181));
  await addPlays(u._id, "edge", 20, daysAgo(179));
  const w = await rebuildWatchlist(u._id, follows(), NOW);
  expect(w.playedIds).toEqual(["edge"]);
});

it("counts only the primary artist", async () => {
  const u = await makeUser();
  await InfosModel.insertMany(Array.from({ length: 25 }, () => ({
    owner: u._id, id: "t", albumId: "al", primaryArtistId: "main",
    artistIds: ["main", "guest"], durationMs: 1, played_at: daysAgo(1),
  })));
  const counts = await getPlayCounts(u._id, 180, NOW);
  expect(counts.get("main")).toBe(25);
  expect(counts.has("guest")).toBe(false);
});

it("falls back to played artists when the follow scope is missing", async () => {
  const u = await makeUser();
  await addPlays(u._id, "p", 30, daysAgo(1));
  const denied = { followedArtists: async () => { throw new HttpError({ status: 403, statusText: "Forbidden", body: "" }); } };
  const w = await rebuildWatchlist(u._id, denied as unknown as FollowSource, NOW);
  expect(w.followScopeMissing).toBe(true);
  expect(w.followedIds).toEqual([]);
  expect(w.playedIds).toEqual(["p"]);
});

it("uses per-user threshold and window", async () => {
  const u = await makeUser();
  await updateSettings(u._id, { scope: { playThreshold: 5, windowDays: 7 } });
  await addPlays(u._id, "a", 5, daysAgo(6));
  await addPlays(u._id, "b", 50, daysAgo(8));
  const w = await rebuildWatchlist(u._id, follows(), NOW);
  expect(w.playedIds).toEqual(["a"]);
});
```

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- watchlist`.
- [ ] **Step 3: Implement** `followedArtists()`, the scope change, `playCounts.ts`, `watchlist.ts` per Interfaces.
- [ ] **Step 4: Run to verify PASS** — same command; then `pnpm --filter @your_spotify/server typecheck`.
- [ ] **Step 5: Commit** — `git commit -m "feat(server): build Tunelore watchlist from follows and play counts"`

---

### Task 4: Alert ledger and baseline

**Files:**
- Create: `apps/server/src/tunelore/alerts.ts`
- Test: `apps/server/test/tunelore/alerts.test.ts`

**Interfaces:**
- Consumes: `AlertModel`, `getSettings`, `setBaseline` (Tasks 1–2).
- Produces:
  - `type Notifier = (userId: Types.ObjectId, kind: AlertKind, items: (Release | TlEvent)[]) => Promise<void>`
  - `deliverNew(userId: Types.ObjectId, kind: AlertKind, items: (Release | TlEvent)[], notifier: Notifier, now = new Date()): Promise<{ baseline: boolean; sent: number }>`
    1. Drop items that already have a ledger entry for (`userId`, `kind`).
    2. If `baselineAt[kind]` is null: write `baseline` entries for the rest, call `setBaseline`, do not call `notifier`, return `{ baseline: true, sent: 0 }`.
    3. Else, if the matching `notify` switch is on and the list is not empty: call `notifier` once with the whole list (burst handling is the notifier's job). A notifier error is logged and does not stop step 4.
    4. Write `notified` entries with `insertMany(…, { ordered: false })`; swallow duplicate-key errors (code 11000) only.

- [ ] **Step 1: Write the failing tests**

```ts
useMemoryMongo();
const rel = (id: string) => ({ id, artistId: "a", artistName: "A", title: id, type: "single", releaseDate: "2026-09-30" }) as Release;

it("first run writes baseline entries and sends nothing", async () => {
  const u = new Types.ObjectId(); const notifier = vi.fn();
  const r = await deliverNew(u, "release", [rel("r1"), rel("r2")], notifier);
  expect(r).toEqual({ baseline: true, sent: 0 });
  expect(notifier).not.toHaveBeenCalled();
  expect(await AlertModel.countDocuments({ userId: u, status: "baseline" })).toBe(2);
  expect((await getSettings(u)).baselineAt.releases).toBeInstanceOf(Date);
});

it("second run notifies only new items", async () => {
  const u = new Types.ObjectId(); const notifier = vi.fn();
  await deliverNew(u, "release", [rel("r1")], notifier);
  const r = await deliverNew(u, "release", [rel("r1"), rel("r2")], notifier);
  expect(r).toEqual({ baseline: false, sent: 1 });
  expect(notifier).toHaveBeenCalledWith(u, "release", [expect.objectContaining({ id: "r2" })]);
});

it("two users are independent", async () => {
  const [a, b] = [new Types.ObjectId(), new Types.ObjectId()]; const notifier = vi.fn();
  await deliverNew(a, "release", [rel("r1")], notifier);
  await deliverNew(a, "release", [rel("r2")], notifier);
  const r = await deliverNew(b, "release", [rel("r1"), rel("r2")], notifier);
  expect(r.baseline).toBe(true);
});

it("records as notified without sending when the switch is off", async () => {
  const u = new Types.ObjectId(); const notifier = vi.fn();
  await deliverNew(u, "event", [], notifier);
  await updateSettings(u, { notify: { events: false } });
  await deliverNew(u, "event", [rel("e1") as unknown as TlEvent], notifier);
  expect(notifier).not.toHaveBeenCalled();
  expect(await AlertModel.countDocuments({ userId: u, itemId: "e1", status: "notified" })).toBe(1);
});

it("still writes the ledger when the notifier throws", async () => {
  const u = new Types.ObjectId();
  await deliverNew(u, "release", [], vi.fn());
  await deliverNew(u, "release", [rel("r1")], vi.fn().mockRejectedValue(new Error("down")));
  expect(await AlertModel.countDocuments({ userId: u, itemId: "r1" })).toBe(1);
});

// Review Focus 5
it("ignores duplicate-key errors from entries written concurrently", async () => {
  const u = new Types.ObjectId();
  await deliverNew(u, "release", [], vi.fn());
  const notifier = vi.fn(async () => {
    await AlertModel.create({ userId: u, kind: "release", itemId: "r1", status: "notified", at: new Date() });
  });
  await expect(deliverNew(u, "release", [rel("r1"), rel("r2")], notifier)).resolves.toEqual({ baseline: false, sent: 2 });
  expect(await AlertModel.countDocuments({ userId: u })).toBe(2);
});
```

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- alerts`.
- [ ] **Step 3: Implement `deliverNew` per Interfaces.**
- [ ] **Step 4: Run to verify PASS.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): add Tunelore alert ledger with silent baseline"`

---

### Task 5: Release sync

**Files:**
- Modify: `apps/server/src/tools/apis/spotifyApi.ts` (add `artistAlbums`)
- Create: `apps/server/src/tunelore/releases.ts`
- Test: `apps/server/test/tunelore/releases.test.ts`

**Interfaces:**
- Consumes: `rebuildWatchlist`, `watchedIds` (Task 3), `deliverNew`, `Notifier` (Task 4), `getGlobal`, `ReleaseModel` (Task 1), upstream `getAllUsers`.
- Produces:
  - `SpotifyAPI.artistAlbums(id: string): Promise<SpotifyAlbumItem[]>` — `GET /artists/{id}/albums?include_groups=album,single&limit=20&market=from_token`, returns `items`. `SpotifyAlbumItem` (exported from `spotifyApi.ts`): `{ id, name, album_type: "album" | "single" | "compilation", total_tracks, release_date, uri, external_urls: { spotify }, images: { url }[] }`.
  - `toRelease(item: SpotifyAlbumItem, artist: { id: string; name: string }, now = new Date()): Release` — EP rule; `coverUrl = images[0]?.url ?? null`; `firstSeenAt = now`.
  - `lookbackDate(checkedAt: Date | null, now = new Date()): string` — `YYYY-MM-DD`; 3 calendar months before `now` when null.
  - `type ReleaseSpotify = Pick<SpotifyAPI, "followedArtists" | "artistAlbums">`
  - `type ReleaseSyncDeps = { spotifyFor: (userId: string) => ReleaseSpotify; notifier: Notifier; now: () => Date }` — defaults: `new SpotifyAPI(userId)`, `notify` from Task 9 (until Task 9 lands, default to a notifier that logs; Task 9 swaps the default), `() => new Date()`.
  - `runReleaseSync(deps?: Partial<ReleaseSyncDeps>): Promise<void>`
    1. For each user: `rebuildWatchlist`. Keep a map artistId → (name, first userId watching it). A watchlist error for one user is logged and that user is skipped.
    2. For each unique artist: `artistAlbums` via that user's client; keep items with `release_date >= lookbackDate(global.releasesCheckedAt)`; upsert by `id` with `$setOnInsert` for `firstSeenAt`. An error for one artist is logged; continue.
    3. For each user: releases with `artistId` in `watchedIds`, then `deliverNew(userId, "release", …)`.
    4. Set `global.releasesCheckedAt = now`.

- [ ] **Step 1: Write the failing tests** (fixtures ported from `legacy/spotinews/tests/spotify.test.js` and `sync.test.js`)

```ts
useMemoryMongo();
const NOW = new Date("2026-10-01T08:00:00Z");
const album = (id: string, o: Partial<SpotifyAlbumItem> = {}): SpotifyAlbumItem => ({
  id, name: `T-${id}`, album_type: "album", total_tracks: 10, release_date: "2026-09-30",
  uri: `spotify:album:${id}`, external_urls: { spotify: `https://open.spotify.com/album/${id}` },
  images: [{ url: `https://img/${id}` }], ...o,
});

it("toRelease classifies a single with more than 2 tracks as ep", () => {
  expect(toRelease(album("x", { album_type: "single", total_tracks: 3 }), { id: "a", name: "A" }).type).toBe("ep");
  expect(toRelease(album("y", { album_type: "single", total_tracks: 2 }), { id: "a", name: "A" }).type).toBe("single");
});

it("lookbackDate is 3 months back when never checked", () => {
  expect(lookbackDate(null, NOW)).toBe("2026-07-01");
  expect(lookbackDate(new Date("2026-09-30T08:00:00Z"), NOW)).toBe("2026-09-30");
});

it("first sync is silent, second sync notifies only the new release", async () => {
  const u = await makeUser();
  let albums = [album("old")];
  const spotify = { followedArtists: async () => [{ id: "a", name: "A" }], artistAlbums: vi.fn(async () => albums) };
  const notifier = vi.fn();
  const deps = { spotifyFor: () => spotify as unknown as ReleaseSpotify, notifier, now: () => NOW };
  await runReleaseSync(deps);
  expect(notifier).not.toHaveBeenCalled();
  albums = [album("old"), album("new")];
  await runReleaseSync(deps);
  expect(notifier).toHaveBeenCalledTimes(1);
  expect(notifier.mock.calls[0]![2].map((r: Release) => r.id)).toEqual(["new"]);
});

it("fetches each artist once for two users and keeps users independent", async () => {
  const [u1, u2] = [await makeUser(), await makeUser()];
  const artistAlbums = vi.fn(async () => [album("r1")]);
  const spotify = { followedArtists: async () => [{ id: "a", name: "A" }], artistAlbums };
  await runReleaseSync({ spotifyFor: () => spotify as unknown as ReleaseSpotify, notifier: vi.fn(), now: () => NOW });
  expect(artistAlbums).toHaveBeenCalledTimes(1);
  expect(await AlertModel.countDocuments({ userId: u1._id })).toBe(1);
  expect(await AlertModel.countDocuments({ userId: u2._id })).toBe(1);
});

it("continues with the next artist when one artist fails", async () => {
  await makeUser();
  const spotify = {
    followedArtists: async () => [{ id: "bad", name: "Bad" }, { id: "ok", name: "Ok" }],
    artistAlbums: vi.fn(async (id: string) => { if (id === "bad") throw new Error("boom"); return [album("r-ok")]; }),
  };
  await runReleaseSync({ spotifyFor: () => spotify as unknown as ReleaseSpotify, notifier: vi.fn(), now: () => NOW });
  expect(await ReleaseModel.countDocuments({ id: "r-ok" })).toBe(1);
});

it("drops albums older than the lookback date", async () => {
  await makeUser();
  const spotify = { followedArtists: async () => [{ id: "a", name: "A" }], artistAlbums: async () => [album("ancient", { release_date: "2020-01-01" })] };
  await runReleaseSync({ spotifyFor: () => spotify as unknown as ReleaseSpotify, notifier: vi.fn(), now: () => NOW });
  expect(await ReleaseModel.countDocuments()).toBe(0);
});
```

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- releases`.
- [ ] **Step 3: Implement `artistAlbums` and `releases.ts` per Interfaces.**
- [ ] **Step 4: Run to verify PASS; run typecheck.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): add Tunelore release sync"`

---

### Task 6: Event providers, deduplication and display grouping

**Files:**
- Create: `apps/server/src/tunelore/events/geo.ts`, `eventim.ts`, `ticketmaster.ts`, `jambase.ts`, `dedupe.ts`, `group.ts`
- Test: `apps/server/test/tunelore/events-providers.test.ts`, `apps/server/test/tunelore/events-group.test.ts`

Port from `legacy/spotinews/src/events.js` and `src/server.js` (`groupEventsForDisplay`). Matching regexes, tribute filter, per-artist date dedup, page caps (5), 100 ms pause between Eventim pages, and the 401 quota refund behave exactly as in Spotinews. Differences from Spotinews: TypeScript; output is `TlEvent` (spec field names, `provider` set, `artistId` per decision 7, `performers` instead of `eventPerformers`; drop `price`, `currency`, `inStock`, `eventThumbUrl` — use `thumbUrl` only); Eventim does **no** geo filter (radius is per user, Task 7); JamBase quota lives in `tl_global`; logging through upstream `logger`.

**Interfaces:**
- Consumes: `getGlobal`, `GlobalModel` (Task 1), `getTuneloreEnv` (Task 1).
- Produces:
  - `geo.ts`: `haversineKm(lat1, lon1, lat2, lon2): number`; `withinRadius(e: Pick<TlEvent, "venueLat" | "venueLon">, lat: number, lon: number, radiusKm: number): boolean` — `false` when either coordinate is null.
  - `type WatchedArtist = { id: string; name: string }`
  - `eventim.ts`: `fetchEventimEvents(artists: WatchedArtist[]): Promise<{ events: TlEvent[]; hadError: boolean }>`; `normalizeEventimEvent(product, artist: WatchedArtist): TlEvent | null`. Event `id` keeps the Spotinews format `ev_${productId}_${normalizedName}`.
  - `ticketmaster.ts`: `fetchTicketmasterEvents(lat, lon, radiusKm, artists: WatchedArtist[]): Promise<TlEvent[]>` — returns `[]` without `TICKETMASTER_API_KEY`; id `tm_${event.id}`.
  - `jambase.ts`: `jambaseBillingPeriod(now = new Date()): string`; `takeJambaseQuota(now?): Promise<boolean>`; `refundJambaseQuota(): Promise<void>`; `fetchJambaseEvents(artists: WatchedArtist[]): Promise<TlEvent[]>` — returns `[]` without `JAMBASE_API_KEY`; id `jb_${identifier}`. `JAMBASE_MONTHLY_LIMIT = 990`.
  - `dedupe.ts`: `deduplicateEvents(events: TlEvent[]): TlEvent[]` — key `lower(artistName)_date`, first wins unless it lacks `ticketUrl` and a later one has it.
  - `group.ts`: `type DisplayEvent = TlEvent & { isFestival: boolean; festivalName: string | null; artists: { name: string; artistId: string | null }[] }`; `groupEventsForDisplay(events: TlEvent[]): DisplayEvent[]` — same grouping rules as Spotinews, sorted by `datetime`; `artists` lists every grouped artist (the client links each one).

- [ ] **Step 1: Port the Spotinews suites as failing tests**

Port these `describe` blocks from `legacy/spotinews/tests/events.test.js` with assertions unchanged except field renames above: `filterByFollowedArtists` (now through `fetchTicketmasterEvents` with a stubbed fetch), `pickThumbUrl`, `fetchNearbyEvents` (key missing, paging), `normalizeJambaseEvent`, `deduplicateEvents`, `fetchJambaseEventsForArtists` (all 8 cases; the quota cases now read `(await getGlobal()).jambaseCount`), `normalizeEventimEvent`, `fetchEventimEventsForArtists`. Drop `getConfiguredLocation` (replaced by per-user settings). Use `stubFetch` + `jsonResponse` from helpers; `useMemoryMongo()` for the quota cases.

Add:

```ts
it("Eventim skips tribute acts and '{artist} by {band}' shows", async () => {
  stubFetch(() => jsonResponse({ totalPages: 1, products: [
    eventimProduct("1", "Linkin Park", ["Linkin Park"]),
    eventimProduct("2", "Linkin Park Tribute Night", ["Some Band"]),
    eventimProduct("3", "Linkin Park by Living Theory", ["Living Theory"]),
  ] }));
  const { events } = await fetchEventimEvents([{ id: "lp", name: "Linkin Park" }]);
  expect(events.map((e) => e.id)).toEqual(["ev_1_linkinpark"]);
  expect(events[0]!.artistId).toBe("lp");
  expect(events[0]!.provider).toBe("eventim");
});

it("Eventim does not match a name inside another word", async () => {
  stubFetch(() => jsonResponse({ totalPages: 1, products: [eventimProduct("1", "Allie X Live", ["Allie X"])] }));
  const { events } = await fetchEventimEvents([{ id: "a", name: "All" }]);
  expect(events).toEqual([]);
});

it("Eventim sets hadError on 429 and stops", async () => {
  const f = stubFetch(() => new Response("", { status: 429 }));
  const r = await fetchEventimEvents([{ id: "a", name: "A" }, { id: "b", name: "B" }]);
  expect(r.hadError).toBe(true);
  expect(f).toHaveBeenCalledTimes(1);
});

it("JamBase billing period rolls on the 28th", () => {
  expect(jambaseBillingPeriod(new Date("2026-10-27T12:00:00"))).toBe("2026-09-28");
  expect(jambaseBillingPeriod(new Date("2026-10-28T12:00:00"))).toBe("2026-10-28");
  expect(jambaseBillingPeriod(new Date("2026-01-05T12:00:00"))).toBe("2025-12-28");
});
```

`eventimProduct(id, name, performers, o?)` is a local fixture builder producing the Eventim product shape used in the legacy tests (`productId`, `name`, `attractions`, `link`, `imageUrl`, `typeAttributes.liveEntertainment.{startDate, location.{name, city, geoLocation}}`).

In `events-group.test.ts`, port the grouping behaviour: single event stays; same artist twice at one venue/date collapses to the clean one; two artists at one venue/date become one festival with `festivalName` = first non-artist event name, else venue name, `artists` listing both; output sorted by `datetime`.

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- events-`.
- [ ] **Step 3: Implement the six modules per Interfaces.**
- [ ] **Step 4: Run to verify PASS; run typecheck.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): port Spotinews event providers to Tunelore"`

---

### Task 7: Event sync per user

**Files:**
- Create: `apps/server/src/tunelore/events/sync.ts`
- Test: `apps/server/test/tunelore/events-sync.test.ts`

**Interfaces:**
- Consumes: Task 6 modules, `deliverNew`, `Notifier` (Task 4), `getSettings`, `setEventsSyncedAt` (Task 2), `WatchlistModel`, `EventModel` (Task 1), upstream `getAllUsers`.
- Produces:
  - `isDue(settings: TlSettings, now: Date): boolean` — `lastSyncAt` null, or `now - lastSyncAt >= intervalHours` hours.
  - `type EventSyncDeps = { notifier: Notifier; now: () => Date }`
  - `syncUserEvents(userId: Types.ObjectId, deps?: Partial<EventSyncDeps>): Promise<void>`
    1. Skip (decision 4) when lat or lon is null, or when no watchlist exists yet.
    2. Artists = watched IDs with names from `watchlist.names` (IDs without a name are skipped).
    3. Eventim; when `hadError` and `fallbackProviders`: Ticketmaster and JamBase via `Promise.allSettled`, a rejected provider is logged and gives `[]`.
    4. `deduplicateEvents([...eventim, ...tm, ...jb])`, upsert each by `id` into `tl_events`.
    5. Candidates = upserted events with `withinRadius` true and date >= today. `deliverNew(userId, "event", candidates, …)`.
    6. `setEventsSyncedAt(userId, now)`.
  - `runEventSync(deps?): Promise<void>` — for every user whose settings are due: `syncUserEvents`; errors per user are logged.
  - `feedEvents(userId: Types.ObjectId, now = new Date()): Promise<TlEvent[]>` — events whose `artistId` is in the user's watched IDs, within radius, upcoming. Used by Task 11 and by step 5 above is equivalent; reuse it.

- [ ] **Step 1: Write the failing tests** (ported cases from `legacy/spotinews/tests/sync.test.js` "runSync — events" plus new ones)

```ts
useMemoryMongo();
const NOW = new Date("2026-10-01T12:00:00Z");
const DUS = { lat: 51.2277, lon: 6.7735 };

async function userWithWatchlist(names: Record<string, string> = { a: "Artist A" }) {
  const u = await makeUser();
  await updateSettings(u._id, { events: { ...DUS, radiusKm: 50 } });
  await WatchlistModel.create({ userId: u._id, followedIds: Object.keys(names), playedIds: [], names, followScopeMissing: false, updatedAt: NOW });
  return u;
}

it("isDue respects intervalHours", () => {
  const s = { events: { intervalHours: 12, lastSyncAt: new Date("2026-10-01T00:00:00Z") } } as TlSettings;
  expect(isDue(s, new Date("2026-10-01T11:59:00Z"))).toBe(false);
  expect(isDue(s, new Date("2026-10-01T12:00:00Z"))).toBe(true);
});

it("radius filter keeps events inside and drops events outside", async () => {
  const u = await userWithWatchlist();
  stubFetch(() => jsonResponse({ totalPages: 1, products: [
    eventimProduct("near", "Artist A", ["Artist A"], { date: "2026-11-01", geo: { latitude: 51.23, longitude: 6.78 } }),
    eventimProduct("far", "Artist A", ["Artist A"], { date: "2026-11-02", geo: { latitude: 48.14, longitude: 11.58 } }),
  ] }));
  const notifier = vi.fn();
  await syncUserEvents(u._id, { notifier, now: () => NOW });            // baseline
  expect(await AlertModel.find({ userId: u._id }).distinct("itemId")).toEqual(["ev_near_artista"]);
  expect(await EventModel.countDocuments()).toBe(2);                     // shared store keeps both
});

// Review Focus 3
it("never alerts events without venue coordinates", async () => {
  const u = await userWithWatchlist();
  stubFetch(() => jsonResponse({ totalPages: 1, products: [
    eventimProduct("nogeo", "Artist A", ["Artist A"], { date: "2026-11-01", geo: {} }),
  ] }));
  await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
  expect(await AlertModel.countDocuments()).toBe(0);
});

// Review Focus 2
it("skips a user without location", async () => {
  const u = await makeUser();
  await WatchlistModel.create({ userId: u._id, followedIds: ["a"], playedIds: [], names: { a: "A" }, followScopeMissing: false, updatedAt: NOW });
  const f = stubFetch(() => jsonResponse({}));
  await syncUserEvents(u._id, { notifier: vi.fn(), now: () => NOW });
  expect(f).not.toHaveBeenCalled();
  expect((await getSettings(u._id)).events.lastSyncAt).toBeNull();
});

it("uses fallback providers only when Eventim fails and the switch is on", async () => { /* port the 3 legacy cases: TM fallback on, skipped when Eventim ok, skipped when switch off */ });

it("second sync notifies only events not seen before", async () => {
  const u = await userWithWatchlist();
  let products = [eventimProduct("e1", "Artist A", ["Artist A"], { date: "2026-11-01", geo: { latitude: 51.23, longitude: 6.78 } })];
  stubFetch(() => jsonResponse({ totalPages: 1, products }));
  const notifier = vi.fn();
  await syncUserEvents(u._id, { notifier, now: () => NOW });
  products = [...products, eventimProduct("e2", "Artist A", ["Artist A"], { date: "2026-11-05", geo: { latitude: 51.23, longitude: 6.78 } })];
  await syncUserEvents(u._id, { notifier, now: () => NOW });
  expect(notifier).toHaveBeenCalledTimes(1);
  expect(notifier.mock.calls[0]![2].map((e: TlEvent) => e.id)).toEqual(["ev_e2_artista"]);
});
```

Write the three fallback cases in full by porting `uses TM as fallback when Eventim errors and fallback is enabled`, `skips TM/JB when Eventim succeeds`, `skips TM/JB when fallback is disabled even if Eventim errors` from the legacy file; the fetch stub routes by `url.hostname`. Move `eventimProduct` into `helpers.ts` so both event test files share it.

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- events-sync`.
- [ ] **Step 3: Implement `events/sync.ts` per Interfaces.**
- [ ] **Step 4: Run to verify PASS; typecheck.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): add per-user Tunelore event sync with radius filter"`

---

### Task 8: Feeds with synergy data

**Files:**
- Create: `apps/server/src/tunelore/feeds.ts`
- Test: `apps/server/test/tunelore/feeds.test.ts`

**Interfaces:**
- Consumes: `getPlayCounts` (Task 3), `getSettings`, `WatchlistModel`, `ReleaseModel`, `feedEvents`, `groupEventsForDisplay` (Tasks 6–7).
- Produces (HTTP response shapes used by Plan 2 — keep names exact):
  - `type Reasons = { followed: boolean; plays: number }` — `plays` is the window play count (0 when below threshold or never played).
  - `type ReleaseFeedItem = Release & { reasons: Reasons }`
  - `type EventFeedItem = DisplayEvent & { plays: number; distanceKm: number }` — `plays` is the max over grouped artists.
  - `releaseFeed(userId, now = new Date()): Promise<ReleaseFeedItem[]>` — releases of watched artists, sorted by `releaseDate` desc, then `firstSeenAt` desc; limit 200.
  - `eventFeed(userId, now = new Date()): Promise<EventFeedItem[]>` — grouped, sorted by `datetime` asc.
  - `artistRadar(userId, artistId: string, now = new Date()): Promise<{ releases: ReleaseFeedItem[]; events: EventFeedItem[] }>` — latest 3 releases of that artist (any artist ID, watched or not) and next 3 events with that `artistId` within radius.

- [ ] **Step 1: Write the failing tests**

```ts
useMemoryMongo();

// Review Focus 4
it("an artist both followed and played appears once with both reasons", async () => {
  const u = await makeUser();
  await addPlays(u._id, "a", 25, new Date());
  await WatchlistModel.create({ userId: u._id, followedIds: ["a"], playedIds: ["a"], names: { a: "A" }, followScopeMissing: false, updatedAt: new Date() });
  await ReleaseModel.create({ ...releaseFixture("r1"), artistId: "a" });
  const feed = await releaseFeed(u._id);
  expect(feed).toHaveLength(1);
  expect(feed[0]!.reasons).toEqual({ followed: true, plays: 25 });
});

it("hides releases of artists outside the watchlist", async () => { /* release of "z" not in watchlist → feed empty */ });
it("sorts releases newest first", async () => { /* 2026-09-01, 2026-09-30 → r(09-30) first */ });
it("eventFeed reports distance and drops past events", async () => { /* one past (2026-09-01), one future within radius → 1 item, distanceKm ≈ haversine */ });
it("artistRadar returns at most 3 of each", async () => { /* 4 releases, 4 events for artist → 3 + 3 */ });
```

Write each stub case in full in the same style; `releaseFixture(id)` and `eventFixture(id, o)` go into `helpers.ts`.

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- feeds`.
- [ ] **Step 3: Implement `feeds.ts`.**
- [ ] **Step 4: Run to verify PASS.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): add Tunelore feeds ranked by play counts"`

---

### Task 9: Notifications

**Files:**
- Create: `apps/server/src/tunelore/notifications.ts`
- Modify: `apps/server/src/tunelore/releases.ts`, `apps/server/src/tunelore/events/sync.ts` (default `notifier` becomes `notify`)
- Test: `apps/server/test/tunelore/notifications.test.ts`

**Interfaces:**
- Consumes: `GlobalModel`/`getGlobal`, `PushSubscriptionModel`, `getSettings` (Tasks 1–2), `Notifier` type (Task 4).
- Produces:
  - `initVapid(): Promise<string>` — generate keys once, store in `tl_global`, call `webpush.setVapidDetails(subject, pub, priv)` (decision 8); returns public key.
  - `type PushPayload = { title: string; body: string; image?: string; url?: string; uri?: string; tag: string }` (decision 10).
  - `releasePayload(r: Release): PushPayload` — title `New ${label}: ${artistName} – ${title}` where label is `album` / `single` / `EP`; body `releaseDate`; `image = coverUrl`; `uri = spotifyUri`; `url = spotifyUrl`; `tag = r.id`.
  - `eventPayload(e: TlEvent): PushPayload` — title `${artistName} @ ${venueCity}`; body `${date} · ${venueName}` with date formatted `en-GB` `{ weekday: "short", day: "numeric", month: "short" }`; `url = ticketUrl ?? eventUrl`; `image = thumbUrl`; `tag = e.id`.
  - `summaryPayload(kind: AlertKind, n: number): PushPayload` — title `${n} new releases` / `${n} new concerts`, body `Open Tunelore to see them`, `url` = `${CLIENT_ENDPOINT}/releases` or `/concerts`, `tag = "summary-" + kind`.
  - `BURST_LIMIT = 5`
  - `notify: Notifier` — builds payloads (one summary when `items.length > BURST_LIMIT`), then sends each payload to push and to ntfy; the two channels run independently (`Promise.allSettled`).
  - `sendPush(userId, payload): Promise<number>` — returns count delivered; 410 deletes the subscription; other errors logged.
  - `sendNtfy(settings: TlSettings, payload: PushPayload): Promise<void>` — no-op unless `ntfy.url` and `ntfy.topic`; `POST ${url}/${topic}`, headers `Title` (RFC 2047: `=?UTF-8?B?${base64}?=`), `Tags` (`musical_note` for releases and release summaries, `microphone` for events), `Click` (`uri ?? url`; omit when absent), `Attach` (`image`; omit when absent); body = `payload.body`.
  - `sendTest(userId): Promise<{ push: number; ntfy: boolean }>` — payload title `Tunelore`, body `Test notification — push is working!`.

- [ ] **Step 1: Write the failing tests** (port `legacy/spotinews/tests/notifications.test.js`; mock `web-push` with `vi.mock("web-push")`)

```ts
useMemoryMongo();
vi.mock("web-push", () => ({ default: { generateVAPIDKeys: vi.fn(() => ({ publicKey: "pub", privateKey: "priv" })), setVapidDetails: vi.fn(), sendNotification: vi.fn() } }));

it("releasePayload formats title, image and deep link", () => {
  const p = releasePayload({ ...releaseFixture("r1"), type: "single", artistName: "Björk", title: "Atopos", spotifyUri: "spotify:album:r1" });
  expect(p.title).toBe("New single: Björk – Atopos");
  expect(p.uri).toBe("spotify:album:r1");
  expect(p.image).toBe(releaseFixture("r1").coverUrl);
});

it("more than 5 alerts send one summary", async () => {
  const u = await makeUser();
  await PushSubscriptionModel.create({ userId: u._id, endpoint: "https://push/1", keys: { p256dh: "k", auth: "a" }, createdAt: new Date() });
  await notify(u._id, "release", Array.from({ length: 7 }, (_, i) => releaseFixture(`r${i}`)));
  expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  expect(JSON.parse(vi.mocked(webpush.sendNotification).mock.calls[0]![1] as string).title).toBe("7 new releases");
});

it("exactly 5 alerts send 5 notifications", async () => { /* same setup, 5 items → 5 calls */ });

it("deletes a subscription that answers 410", async () => {
  const u = await makeUser();
  await PushSubscriptionModel.create({ userId: u._id, endpoint: "https://push/gone", keys: { p256dh: "k", auth: "a" }, createdAt: new Date() });
  vi.mocked(webpush.sendNotification).mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }));
  await sendPush(u._id, summaryPayload("release", 6));
  expect(await PushSubscriptionModel.countDocuments()).toBe(0);
});

it("ntfy failure does not block push, push failure does not block ntfy", async () => { /* fetch rejects → push still called; sendNotification rejects (500) → fetch still called */ });

// Review Focus 1
it("encodes non-ASCII ntfy titles", async () => {
  const f = stubFetch(() => new Response(""));
  await sendNtfy({ ntfy: { url: "https://ntfy.sh", topic: "t" } } as TlSettings, releasePayload({ ...releaseFixture("r"), artistName: "Sigur Rós 🎵", title: "Ára" }));
  const headers = new Headers(f.mock.calls[0]![1]!.headers);
  expect(headers.get("Title")).toMatch(/^=\?UTF-8\?B\?.+\?=$/);
  expect(Buffer.from(headers.get("Title")!.slice(10, -2), "base64").toString()).toBe("New album: Sigur Rós 🎵 – Ára");
  expect(headers.get("Attach")).toBe(releaseFixture("r").coverUrl);
});

it("initVapid stores keys once", async () => { /* call twice → generateVAPIDKeys called once, returns "pub" */ });
```

Write the stub cases in full in the same style.

- [ ] **Step 2: Run to verify FAIL** — `pnpm --filter @your_spotify/server test -- notifications`.
- [ ] **Step 3: Implement `notifications.ts`; switch defaults in `releases.ts` and `events/sync.ts` to `notify`.**
- [ ] **Step 4: Run the whole suite** — `pnpm --filter @your_spotify/server test`, expected all PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(server): add Tunelore push and ntfy notifications with burst summary"`

---

### Task 10: Scheduler and server start

**Files:**
- Modify: `apps/server/src/tools/lock.ts` (`class Lock` → `export class Lock`)
- Create: `apps/server/src/tunelore/scheduler.ts`
- Modify: `apps/server/src/bin/www.ts` (after `dbLoop()`: `startTunelore().catch(logger.error);`)
- Test: `apps/server/test/tunelore/scheduler.test.ts`

**Interfaces:**
- Consumes: `runReleaseSync` (Task 5), `runEventSync` (Task 7), `initVapid` (Task 9), `getTuneloreEnv` (Task 1), `Lock`.
- Produces:
  - `withLock(lock: Lock, job: () => Promise<void>): () => Promise<void>` — skips (logs debug) when the lock is already held instead of queueing, so a slow run never stacks up; always unlocks in `finally`. Add `isLocked(): boolean` to `Lock` only if needed — prefer a local `running` flag next to the lock.
  - `startTunelore(): Promise<void>` — `await initVapid()`; `cron.schedule(RELEASE_CRON, withLock(releaseLock, runReleaseSync))`; `cron.schedule("0 * * * *", withLock(eventLock, runEventSync))`. Invalid `RELEASE_CRON` (`cron.validate` false): log error and fall back to `0 8 * * *`.

- [ ] **Step 1: Write the failing tests**

```ts
it("withLock skips a run while the previous one is still running", async () => {
  let release!: () => void;
  const job = vi.fn(() => new Promise<void>((r) => { release = r; }));
  const run = withLock(new Lock("t"), job);
  const first = run();
  await run();
  expect(job).toHaveBeenCalledTimes(1);
  release(); await first;
  await run();
  expect(job).toHaveBeenCalledTimes(2);
});

it("withLock releases after a failing job", async () => {
  const run = withLock(new Lock("t"), vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue(undefined));
  await run(); await run();
  // second call ran → no throw, lock was released
});
```

- [ ] **Step 2: Run to verify FAIL.**
- [ ] **Step 3: Implement; hook into `www.ts`.**
- [ ] **Step 4: Run to verify PASS; typecheck.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): schedule Tunelore release and event syncs"`

---

### Task 11: HTTP routes

**Files:**
- Create: `apps/server/src/tunelore/routes.ts`
- Modify: `apps/server/src/tools/apis/spotifyApi.ts` (add `playContext(contextUri: string): Promise<void>`)
- Modify: `apps/server/src/app.ts` (`app.use("/tunelore", tuneloreRouter);` after `/search`)
- Test: `apps/server/test/tunelore/routes.test.ts`

**Interfaces:**
- Consumes: everything above; upstream `logged`, `validate`, `LoggedRequest`, `createPrivateData`, `getPrivateData`.
- Produces (contract for Plan 2; all routes `logged`, JSON):

| Method + path | Body / params | Response |
| --- | --- | --- |
| `GET /tunelore/releases` | — | `ReleaseFeedItem[]` |
| `GET /tunelore/events` | — | `EventFeedItem[]` |
| `GET /tunelore/artist/:id/radar` | `id` string | `{ releases: ReleaseFeedItem[]; events: EventFeedItem[] }` |
| `GET /tunelore/settings` | — | `{ settings: TlSettings; followScopeMissing: boolean }` (`followScopeMissing` from the watchlist, `false` when none) |
| `PUT /tunelore/settings` | `SettingsPatch` | same as GET |
| `GET /tunelore/push/key` | — | `{ publicKey: string }` |
| `POST /tunelore/push/subscribe` | `{ endpoint: url, keys: { p256dh: string, auth: string } }` | `201` empty; same endpoint again updates `userId` and keys |
| `DELETE /tunelore/push/subscribe` | `{ endpoint }` | `204`; deletes only when it belongs to the caller |
| `POST /tunelore/notify/test` | — | `{ push: number, ntfy: boolean }` |
| `POST /tunelore/play` | `{ uri }` matching `/^spotify:album:[A-Za-z0-9]{22}$/` | `204`; a Spotify `HttpError` gives `400 { spotifyStatus: number }` (404 = no active device, 403 = Premium required) |

Validation errors use upstream `validate` (gives 400). Settings validation uses `settingsPatchSchema` through `validate`.

- Test helper (add to `helpers.ts`): `authCookie(userId: string): Promise<string>` — `createPrivateData()` when `getPrivateData()` is empty, then `token=${sign({ userId }, jwtPrivateKey, { expiresIn: "1h" })}`.

- [ ] **Step 1: Write the failing tests**

```ts
useMemoryMongo();
vi.mock("web-push", /* same factory as Task 9 */);

const routes: [string, string][] = [
  ["get", "/tunelore/releases"], ["get", "/tunelore/events"], ["get", "/tunelore/artist/a/radar"],
  ["get", "/tunelore/settings"], ["put", "/tunelore/settings"], ["get", "/tunelore/push/key"],
  ["post", "/tunelore/push/subscribe"], ["delete", "/tunelore/push/subscribe"], ["post", "/tunelore/notify/test"],
  ["post", "/tunelore/play"],
];
it.each(routes)("%s %s rejects unauthenticated requests", async (method, path) => {
  const res = await (request(app) as any)[method](path);
  expect(res.status).toBe(401);
});

it("PUT /tunelore/settings validates and saves", async () => {
  const u = await makeUser(); const cookie = await authCookie(u._id.toString());
  const bad = await request(app).put("/tunelore/settings").set("Cookie", cookie).send({ events: { intervalHours: 5 } });
  expect(bad.status).toBe(400);
  const ok = await request(app).put("/tunelore/settings").set("Cookie", cookie).send({ scope: { playThreshold: 10 } });
  expect(ok.status).toBe(200);
  expect(ok.body.settings.scope.playThreshold).toBe(10);
});

it("push subscribe stores and unsubscribe removes only own endpoint", async () => { /* user A subscribes; user B DELETE same endpoint → still 1 doc; A DELETE → 0 */ });
it("GET /tunelore/releases returns the caller's feed only", async () => { /* two users, different watchlists */ });
it("POST /tunelore/play rejects a non-album uri", async () => { /* { uri: "spotify:track:…" } → 400 */ });
it("GET /tunelore/settings reports followScopeMissing", async () => { /* watchlist with followScopeMissing true → body.followScopeMissing true */ });
```

Write the stub cases in full in the same style. If the first request hits `ErrorTypeToHTTPCode` mapping something other than 401 for `NOT_LOGGED`, assert the status that mapping gives and note it — do not change upstream error handling.

- [ ] **Step 2: Run to verify FAIL.**
- [ ] **Step 3: Implement `routes.ts`; register in `app.ts`.**
- [ ] **Step 4: Full verification**

Run: `pnpm --filter @your_spotify/server test && pnpm --filter @your_spotify/server typecheck && pnpm --filter @your_spotify/server lint && pnpm --filter @your_spotify/server build`
Expected: all tests PASS, `tsc` 0 errors, oxlint/oxfmt clean (run `lint:fix` first if only formatting fails), build writes `build/index.js`.

- [ ] **Step 5: Commit** — `git commit -m "feat(server): expose Tunelore API routes"`

---

## Self-review notes

- Spec §3 data model → Tasks 1, 2, 3; §4 scheduler → Task 10; release sync → Task 5; event sync → Tasks 6–7; Spotify access + 403 → Task 3; error handling → Tasks 4, 5, 7, 9; §6 server notifications + routes → Tasks 9, 11; §5 synergy data (reasons, sort by plays, cross-links, artist radar) → Task 8; §8 server coverage list → Tasks 3, 4, 6, 7, 9, 11.
- Client, rebrand, PWA → Plan 2. CI, images, compose, version line, removal of `legacy/` → Plan 3.
