# Concert Tracking in Tunelore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port Medialore's concert tracking (setlist.fm, setlists, festivals, posters, stats, imports) into Tunelore, next to the existing concert discovery, and import the Medialore data.

**Architecture:** New server module `apps/server/src/tunelore/concerts/` with three Mongo collections (shared event snapshot, per-user entry, poster bytes), jobs on the existing node-cron scheduler, REST under `/tunelore/concerts`. Client code lives in `apps/client/src/tunelore/concerts/` and reuses the Radar components. Behaviour is ported from Medialore `src/app/concerts/*`; read the named Python file for each rule before writing the TS version.

**Tech Stack:** Express 5, mongoose 9, zod, node-cron, Vitest + mongodb-memory-server + supertest; React, MUI, SWR-style `useTuneloreFeed`; new deps `sharp` (server) and `fflate` (server).

**Spec:** `docs/superpowers/specs/2026-10-31-concerts-from-medialore-design.md`

Companion plans (Medialore repo): `docs/superpowers/plans/2026-10-31-concerts-export-and-hide.md` (runs before this plan ships) and `docs/superpowers/plans/2026-10-31-concerts-removal.md` (runs after the import is verified).

## Global Constraints

- Only touch Tunelore paths (`apps/server/src/tunelore`, `apps/server/test`, `apps/client/src/tunelore`, `apps/client/public/sw.js`) plus the minimal hook-in lines in `apps/client/src/App.tsx`, `apps/client/src/scenes/Settings/Settings.tsx`, `apps/server/package.json`, `docker-compose.tunelore.yml`, `README.md`. Never reformat upstream files.
- Format/lint exactly like CI: from `apps/server`: `node_modules/.bin/oxfmt -c ../dev/.oxfmtrc.json --check src/tunelore test`; from `apps/client`: `node_modules/.bin/oxfmt -c ../dev/.oxfmtrc.json --check src/tunelore public/sw.js`; `oxlint` on everything.
- PATH: `corepack enable --install-directory ~/.local/bin && export PATH=~/.local/bin:$PATH` before `pnpm`.
- Server tests need `MONGOMS_DOWNLOAD_MIRROR=https://downloads.mongodb.org` on the first run in a fresh container.
- `gh` always with `--repo xinput/tunelore`. Never bump versions by hand.
- Work on branch `feat/concert-tracking` from `main`, one PR, no draft. Before every push to the PR: `[ "$(gh pr view N --repo xinput/tunelore --json state --jq .state)" = OPEN ]`.
- No claude.ai session URLs in commits or PR bodies.
- Env: `SETLISTFM_API_KEY` or `SETLISTFM_API_KEY_FILE`; `DEGOOG_URL`. Both optional; a missing one turns its feature off, never crashes.
- Schedules: setlist sync `0 4 * * *`, poster search `30 4 * * *`, scheduled setlist.fm import `45 4 * * *`.
- Setlist sync offsets: 1, 3, 7, 14, 30 days after the event's last day. Manual refresh: once per 5 min per event.
- Posters: WebP, longest side ≤ 1200 px, upload ≤ 10 MB, image MIME only; nightly search 40 events per run.
- Unknown event time = 20:00 local; completed entry end = 23:00 on the last day.
- Medialore zip: `format: "medialore-concerts"`, `version: 1`, zip ≤ 200 MB.
- Status values: `planning`, `completed`, `dropped`. Score 0–10 or null.
- UI copy: tabs "Near you", "My concerts", "Stats"; buttons "I'm going", "Refresh setlist", "Find poster", "Not part of this event", "Import attended", "Import from Medialore"; badges "Going", "Not on Eventim anymore"; card "Did you go?".

## Review Focus

1. **Eventim event with no time and a DST date** (e.g. 2026-03-29): `startsAt` must be 20:00 Europe/Berlin local, not UTC-shifted. → Task 3 test `startsAt uses 20:00 local on DST day`.
2. **Same show tracked twice** (once from discovery "I'm going", once from search): must yield one entry, not two. → Task 4 test `trackConcert is idempotent per user+event+start`.
3. **Medialore zip with a concert whose poster file is missing or whose `event.setlists` is `{}`**: import continues, warning counted, entry still created. → Task 11 tests.
4. **setlist.fm 429 / timeout during nightly sync**: no setlist or `setlistsCheckedAt` change, event retried next run. → Task 6 test `provider error leaves event untouched`.
5. **Discovery sync for a user without location** (lat/lon null): must not mark tracked Eventim events as delisted. → Task 12 test `skipped sync never delists`.

---

## File Structure

Server, new (`apps/server/src/tunelore/concerts/`):

| File | Responsibility |
|---|---|
| `types.ts` | `ConcertEvent`, `ConcertEntry`, `ConcertPoster`, `Snapshot`, `Setlists` types |
| `env.ts` | `concertsEnv()`: setlist.fm key (incl. `_FILE`), degoog URL |
| `text.ts` | title rules, `venueKey`, `cityKey`, exonyms |
| `snapshot.ts` | build snapshots from Eventim / setlist.fm, festival detection, headliner rank, `startsAt` |
| `setlistfm.ts` | setlist.fm API client |
| `store.ts` | event upsert, track/update/delete entries, list, detail, hide stage |
| `search.ts` | combined Upcoming/Past search with area filter |
| `setlists.ts` | nightly sync + manual refresh |
| `posters/store.ts` | poster bytes in Mongo, WebP conversion, download allowlist |
| `posters/search.ts` | degoog + Brave decode + auto-pick + Deezer fallback, nightly run + repair |
| `stats.ts` | concert statistics |
| `importSetlistfm.ts` | attended import |
| `importMedialore.ts` | Medialore zip import |
| `discovery.ts` | hook from discovery sync: update/delist tracked Eventim events |
| `routes.ts` | REST router |

Server, modified: `tunelore/models.ts` (schemas + `tuneloreModels`), `tunelore/settings.ts` (`concerts` settings), `tunelore/events/eventim.ts` (extract `fetchEventimProducts`), `tunelore/events/sync.ts` (call discovery hook), `tunelore/scheduler.ts`, `tunelore/routes.ts` (mount), `package.json`.

Tests: `apps/server/test/tunelore/concerts/*.test.ts`, fixtures in `apps/server/test/tunelore/concerts/fixtures/` copied from Medialore `src/app/tests/mock_data/setlistfm_*.json`.

Client, new (`apps/client/src/tunelore/concerts/`): `api.ts`, `MyConcerts.tsx`, `AddConcertDialog.tsx`, `ConcertDetailPage.tsx`, `SetlistBlock.tsx`, `PosterPicker.tsx`, `ConcertStats.tsx`, `DidYouGoCard.tsx`, `status.ts` (+ `status.test.ts`), `setlists.ts` (+ test), `settings/ConcertsSettings.tsx`. Modified: `ConcertsPage.tsx`, `EventRow.tsx`, `EventDetailSheet.tsx`, `design/UpcomingConcertsCard.tsx`, `design/upcoming.ts` (+ test), `types.ts`, `App.tsx` (route), `scenes/Settings/Settings.tsx` (tab).

---

### Task 1: Models, env, dependencies

**Files:**
- Create: `apps/server/src/tunelore/concerts/types.ts`, `apps/server/src/tunelore/concerts/env.ts`
- Modify: `apps/server/src/tunelore/models.ts`, `apps/server/src/tunelore/settings.ts`, `apps/server/package.json`
- Test: `apps/server/test/tunelore/concerts/models.test.ts`, `apps/server/test/tunelore/concerts/env.test.ts`

**Interfaces:**
- Produces:
  - Types per spec §3.1–3.3: `ConcertEvent` (fields exactly as spec table, camelCase), `ConcertEntry`, `ConcertPoster`, `ConcertStatus = "planning" | "completed" | "dropped"`, `Setlists` (same JSON shape as Medialore `ConcertEvent.setlists`; read `src/app/concerts/sync.py` for it).
  - `ConcertEventModel` (`tl_concert_events`, unique `key`), `ConcertModel` (`tl_concerts`, unique `{userId, eventKey, startDate}`, index `{userId, status}`), `ConcertPosterModel` (`tl_concert_posters`), all appended to `tuneloreModels`.
  - `TlSettings.concerts: { setlistfmUsername: string | null; setlistfmAuto: boolean; setlistfmLastImportAt: Date | null }` with defaults `null`, `false`, `null`; patchable via `settingsPatchSchema`.
  - `concertsEnv(): { setlistfmKey?: string; degoogUrl?: string }` reading `SETLISTFM_API_KEY`, else the file at `SETLISTFM_API_KEY_FILE` (trimmed), and `DEGOOG_URL` (trailing `/` stripped).

- [ ] **Step 1: Add deps** — `pnpm --filter @your_spotify/server add sharp fflate`; check `pnpm-lock.yaml` changed and `Dockerfile.server*` builds sharp (prebuilt linux-x64 binary; no extra apt packages expected — verify with `docker build -f Dockerfile.server.production .` if Docker is available, else note it in the PR).
- [ ] **Step 2: Write failing tests**

```ts
it("rejects a second event with the same key", async () => {
  await ConcertEventModel.create(eventDoc("eventim:1"));
  await expect(ConcertEventModel.create(eventDoc("eventim:1"))).rejects.toThrow(/duplicate key/);
});
it("allows repeats with different start dates but not the same one", async () => { /* two creates ok, third with same startDate throws */ });
it("settings default concerts block", async () => {
  const s = await getSettings(user._id);
  expect(s.concerts).toEqual({ setlistfmUsername: null, setlistfmAuto: false, setlistfmLastImportAt: null });
});
it("reads the setlist.fm key from the _FILE path", () => { /* write tmp file "abc\n", set env, expect setlistfmKey === "abc" */ });
it("strips trailing slash from DEGOOG_URL", () => { /* "https://x/" -> "https://x" */ });
```

- [ ] **Step 3: Run** `pnpm --filter @your_spotify/server test -- concerts/models concerts/env` → FAIL (modules missing).
- [ ] **Step 4: Implement** types, schemas, settings field + zod patch, `concertsEnv()`.
- [ ] **Step 5: Run** same command → PASS; also full `pnpm --filter @your_spotify/server test -- tunelore/models tunelore/settings` → PASS.
- [ ] **Step 6: Commit** `feat(concerts): models, settings and env for concert tracking`

### Task 2: setlist.fm client

**Files:**
- Create: `apps/server/src/tunelore/concerts/setlistfm.ts`, `apps/server/test/tunelore/concerts/fixtures/*.json` (copy all `setlistfm_*.json` from Medialore `src/app/tests/mock_data/`)
- Test: `apps/server/test/tunelore/concerts/setlistfm.test.ts`

**Interfaces:**
- Consumes: `concertsEnv()` (Task 1).
- Produces:
  - `class SetlistfmError extends Error { status?: number }`
  - `type SfmSetlist` (raw setlist.fm setlist JSON, typed for the fields Medialore reads), `type SfmArtist = { mbid: string; name: string; sortName: string }`
  - `createSetlistfmClient(opts: { apiKey: string; timeoutMs?: number }): SetlistfmClient` with
    - `searchArtists(name: string): Promise<SfmArtist[]>`
    - `searchSetlists(q: { artistMbid?: string; cityName?: string; date?: string /* dd-MM-yyyy */; venueId?: string; p?: number }): Promise<{ setlists: SfmSetlist[]; total: number; page: number; perPage: number }>`
    - `userAttended(username: string, p?: number): Promise<{ setlists: SfmSetlist[]; total: number }>`
  - `getSetlistfmClient(): SetlistfmClient | null` (null when no key).
- Port from Medialore `src/app/providers/setlistfm.py`: base URL `https://api.setlist.fm/rest/1.0`, headers `x-api-key`, `Accept: application/json`; 404 on search = empty result, not an error.

- [ ] **Step 1: Write failing tests** with `stubFetch` + fixtures:

```ts
it("sends the api key header and parses setlists", async () => {
  const f = stubFetch(() => jsonResponse(fixture("setlistfm_setlists_rammstein.json")));
  const r = await client.searchSetlists({ artistMbid: "b2d122f9-eadb-4930-a196-8f221eeb0c66" });
  expect(f.mock.calls[0][1].headers["x-api-key"]).toBe("k");
  expect(r.setlists.length).toBeGreaterThan(0);
});
it("treats 404 as an empty result", async () => { /* 404 -> { setlists: [], total: 0 } */ });
it("throws SetlistfmError with status on 429", async () => { /* status 429 */ });
it("getSetlistfmClient returns null without a key", () => { /* env unset */ });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(concerts): setlist.fm client`

### Task 3: Text rules and snapshots

**Files:**
- Create: `apps/server/src/tunelore/concerts/text.ts`, `apps/server/src/tunelore/concerts/snapshot.ts`
- Test: `apps/server/test/tunelore/concerts/text.test.ts`, `apps/server/test/tunelore/concerts/snapshot.test.ts`

**Interfaces:**
- Consumes: `SfmSetlist` (Task 2), `ConcertEvent` (Task 1), `TlEvent` and the Eventim product type from `events/eventim.ts`.
- Produces:
  - `text.ts`: `venueKey(venue: string, city: string): string`, `cityKey(city: string): string`, `concertTitle(artist: string, tour: string, venue: string): string` ("Band - Tour", else "Band @ Venue"). Port from `src/app/concerts/text.py` incl. exonym table.
  - `snapshot.ts`:
    - `type Snapshot = Omit<ConcertEvent, "posterId" | "posterSearchedAt" | "setlistsCheckedAt" | "setlistsLastUpdated">` plus `posterUrl: string | null` (image to download).
    - `fromEventimProduct(product: EventimProduct): Snapshot` (key `eventim:<productId>`, festival when multi-day range or stage-like venue, festival lineup drops the festival name unless the title starts with it, no headliner flag for festivals).
    - `fromSetlistfmBill(setlists: SfmSetlist[], opts?: { attendedOnly?: string[] }): Snapshot` (key `setlistfm:<id of the headliner setlist>`; headliner by `headlinerRank`; festival when setlists span several venues of one city/date).
    - `headlinerRank(s: SfmSetlist): [number, number, number]` = (act named in its tour name, has tour, song count). Ignore `info`.
    - `startsAt(e: Pick<ConcertEvent, "date" | "time">, tz: string): Date` — `time ?? "20:00"` in `tz`.
    - `defaultEntry(snapshot: Snapshot, now: Date, tz: string): Pick<ConcertEntry, "status" | "startDate" | "endDate">` — past → completed, start = `startsAt`, end = 23:00 local on last day; upcoming → planning, no dates.

- [ ] **Step 1: Write failing tests** (port cases from Medialore `test_text.py`, `test_snapshot.py`, `test_polish.py`, migration 0070):

```ts
it("Paleface Swiss beats a longer support set", () => {
  const snap = fromSetlistfmBill([support("Static Dress", 14, ""), act("Paleface Swiss", 12, "Cursed Tour 2026")]);
  expect(snap.title).toBe("Paleface Swiss - Cursed Tour 2026");
  expect(snap.artists.find((a) => a.headliner)?.name).toBe("Paleface Swiss");
});
it("titles fall back to Band @ Venue", () => expect(concertTitle("A", "", "E-Werk")).toBe("A @ E-Werk"));
it("venueKey merges E-Werk Köln and E-Werk in Cologne", () =>
  expect(venueKey("E-Werk Köln", "Köln")).toBe(venueKey("E-Werk", "Cologne")));
it("detects a multi-day Eventim product as festival", () => { /* startDate != endDate -> isFestival */ });
it("startsAt uses 20:00 local on DST day", () =>
  expect(startsAt({ date: "2026-03-29", time: null }, "Europe/Berlin").toISOString()).toBe("2026-03-29T18:00:00.000Z"));
it("defaultEntry: past show is completed ending 23:00 local", () => { /* endDate === 2026-01-29T22:00:00Z for Berlin winter */ });
it("gelsenkirchen fixture builds the full bill", () => { /* setlistfm_event_gelsenkirchen.json: venue, city, artists as Medialore test_snapshot expects */ });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (timezone via `Intl`/existing `wrapped/period.ts` helpers; no new date lib). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(concerts): titles, venue keys and snapshots`

### Task 4: Store — track, list, detail, hide stage

**Files:**
- Create: `apps/server/src/tunelore/concerts/store.ts`
- Test: `apps/server/test/tunelore/concerts/store.test.ts`

**Interfaces:**
- Consumes: models (Task 1), `Snapshot`, `defaultEntry` (Task 3).
- Produces:
  - `upsertEvent(s: Snapshot): Promise<ConcertEvent>` — insert or refresh snapshot fields; never clears setlists, poster, hidden venues.
  - `trackConcert(userId: Types.ObjectId, s: Snapshot, now: Date, tz: string): Promise<ConcertEntry>` — upserts event, then entry via `defaultEntry`; returns existing entry when the same `(userId, eventKey, startDate)` exists.
  - `updateEntry(userId, entryId, patch: Partial<Pick<ConcertEntry, "status" | "score" | "notes" | "startDate" | "endDate">>): Promise<ConcertEntry | null>`; `deleteEntry(userId, entryId): Promise<boolean>`.
  - `listMine(userId): Promise<{ upcoming: ConcertListItem[]; past: ConcertListItem[] }>` — upcoming soonest first, past newest first by event last day; `ConcertListItem = { entry: ConcertEntry; event: ConcertEvent; posterUrl: string | null }`.
  - `getDetail(userId, key): Promise<{ event: ConcertEvent; entries: ConcertEntry[]; posterUrl: string | null } | null>`.
  - `hideStage(key: string, venueId: string): Promise<void>` — adds to `hiddenVenues`, drops that venue's setlists.
  - `posterUrl(e: ConcertEvent): string | null` → `/tunelore/concerts/posters/<posterId>.webp?v=<updatedAt ms>`.

- [ ] **Step 1: Write failing tests**

```ts
it("trackConcert is idempotent per user+event+start", async () => {
  await trackConcert(u._id, snap, now, tz);
  await trackConcert(u._id, snap, now, tz);
  expect(await ConcertModel.countDocuments()).toBe(1);
});
it("upsertEvent keeps stored setlists and poster", async () => { /* set setlists+posterId, upsert again, still set */ });
it("listMine orders upcoming soonest and past newest", async () => { /* 3 events, assert key order */ });
it("hideStage removes the venue's setlists", async () => { /* festival with 2 venues, hide one */ });
it("another user's entry is invisible", async () => { /* getDetail for u2 -> entries [] */ });
```

- [ ] **Step 2–4:** run FAIL → implement → run PASS.
- [ ] **Step 5: Commit** `feat(concerts): track, list and detail store`

### Task 5: Search

**Files:**
- Create: `apps/server/src/tunelore/concerts/search.ts`
- Modify: `apps/server/src/tunelore/events/eventim.ts` (extract the page request into `fetchEventimProducts`; `fetchEventimEvents` calls it, behaviour unchanged)
- Test: `apps/server/test/tunelore/concerts/search.test.ts`; existing `apps/server/test/tunelore/events-providers.test.ts` must stay green.

**Interfaces:**
- Consumes: `fetchEventimProducts`, `fromEventimProduct`, `fromSetlistfmBill`, `getSetlistfmClient`, `withinRadius` (`events/geo.ts`), `getSettings`.
- Produces:
  - `fetchEventimProducts(term: string, page: number): Promise<{ products: EventimProduct[]; totalPages: number }>` in `eventim.ts`.
  - `searchConcerts(userId, q: { query: string; city?: string; nearby: boolean; page: number }): Promise<{ upcoming: SearchHit[]; past: SearchHit[]; pastEnabled: boolean; area: { lat: number; lon: number; radiusKm: number } | null }>`, `SearchHit = { snapshot: Snapshot; tracked: boolean }`.
- Rules (port `src/app/concerts/search.py`): Eventim add-on filter (camping, Plakette, Parzelle, Boxenplatz, VIP); past via artist mbid lookup then `artistMbid` search, grouped per venue+date; area from `settings.events` when `nearby` and lat/lon set; setlist.fm reads up to 5 pages and paginates locally (20 per page); a typed `city` replaces the area for past; hits without coordinates are kept.

- [ ] **Step 1: Write failing tests**

```ts
it("drops Eventim add-on products", async () => { /* products "Rock am Ring", "Rock am Ring Camping" -> 1 hit */ });
it("filters by radius but keeps hits without coordinates", async () => { /* one far, one null geo */ });
it("nearby=false ignores the area", async () => { /* far hit returned */ });
it("past is disabled without a setlist.fm key", async () => { /* pastEnabled false, no setlist.fm fetch */ });
it("marks already tracked hits", async () => { /* trackConcert first, tracked true */ });
```

- [ ] **Step 2–4:** FAIL → implement → PASS (run `events-providers` too).
- [ ] **Step 5: Commit** `feat(concerts): combined upcoming and past search`

### Task 6: Setlist sync and refresh

**Files:**
- Create: `apps/server/src/tunelore/concerts/setlists.ts`
- Test: `apps/server/test/tunelore/concerts/setlists.test.ts`

**Interfaces:**
- Consumes: `getSetlistfmClient`, `ConcertEventModel`, `ConcertModel` (only events with at least one non-dropped entry are synced).
- Produces:
  - `CHECK_OFFSETS = [1, 3, 7, 14, 30]`
  - `isDue(e: ConcertEvent, today: string): boolean` — port `sync.py::is_due`.
  - `syncEvent(e: ConcertEvent, now: Date): Promise<"updated" | "unchanged" | "error">` — normal show: headliner mbid + date + city; festival: city + date, skip `hiddenVenues`; adds support acts; replaces setlists only when setlist.fm `lastUpdated` > `setlistsLastUpdated`; sets `setlistsCheckedAt` only on success.
  - `runSetlistSync(now?: Date): Promise<{ checked: number; updated: number; errors: number }>`
  - `refreshSetlists(key: string, now: Date): Promise<"updated" | "unchanged" | "too-soon" | "error" | "disabled">` — `too-soon` when `setlistsCheckedAt` < 5 min ago.

- [ ] **Step 1: Write failing tests**

```ts
it.each([[1, true], [2, false], [3, true], [30, true], [31, false]])("isDue on day +%i is %s", ...);
it("replaces setlists only when lastUpdated is newer", async () => { /* older lastUpdated -> unchanged */ });
it("provider error leaves event untouched", async () => {
  stubFetch(() => new Response("", { status: 429 }));
  expect(await syncEvent(e, now)).toBe("error");
  expect((await ConcertEventModel.findOne({ key: e.key }))!.setlistsCheckedAt).toBeNull();
});
it("festival skips hidden venues", async () => { /* festival day fixtures p1+p2, one hidden */ });
it("refresh is limited to once per 5 minutes", async () => { /* checkedAt now-2min -> too-soon */ });
```

- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(concerts): nightly setlist sync and manual refresh`

### Task 7: Poster storage, download, upload

**Files:**
- Create: `apps/server/src/tunelore/concerts/posters/store.ts`
- Test: `apps/server/test/tunelore/concerts/posters-store.test.ts`

**Interfaces:**
- Consumes: `ConcertPosterModel`, `ConcertEventModel`, `sharp`.
- Produces:
  - `MAX_UPLOAD_BYTES = 10 * 1024 * 1024`, `MAX_SIDE = 1200`
  - `toWebp(input: Buffer): Promise<{ data: Buffer; width: number; height: number }>` — rotate by EXIF, fit inside 1200×1200, no enlargement.
  - `isAllowedPosterUrl(url: string, degoogUrl?: string): boolean` — `https://www.eventim.de/obj/mam/…`, `https://www.eventim.de/obj/media/…`, `${degoogUrl}/api/proxy/image…`, `https://*.dzcdn.net/…`, Brave thumbnail host `https://imgs.search.brave.com/…`.
  - `downloadPoster(url: string): Promise<Buffer>` — rejects non-allowlisted URLs and non-image content types.
  - `savePoster(key: string, webp: { data; width; height }, sourceUrl: string): Promise<void>` — replaces the event's poster doc, sets `posterSourceUrl`.
  - `readPoster(id: string): Promise<ConcertPoster | null>`.

- [ ] **Step 1: Write failing tests**

```ts
it("scales a 3000x2000 jpeg to 1200x800 webp", async () => { /* sharp-generated input */ });
it("rejects a non-allowlisted host", () => expect(isAllowedPosterUrl("https://evil.example/x.jpg")).toBe(false));
it("rejects text/html responses", async () => { /* stubFetch html -> throws */ });
it("savePoster replaces the previous poster document", async () => { /* count stays 1, updatedAt changes */ });
```

- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(concerts): poster storage and download`

### Task 8: Poster search and repair

**Files:**
- Create: `apps/server/src/tunelore/concerts/posters/search.ts`
- Test: `apps/server/test/tunelore/concerts/posters-search.test.ts`

**Interfaces:**
- Consumes: Task 7 functions, `concertsEnv().degoogUrl`, Deezer search `https://api.deezer.com/search/artist?q=` (direct fetch; the existing `weekly/deezer.ts` client lacks pictures and fan counts — do not change it).
- Produces:
  - `decodeBraveSource(thumbUrl: string): string | null` — base64url segment after the `g:ce` option; port `artwork.py`.
  - `type PosterCandidate = { imageUrl: string; thumbUrl: string; title: string; width: number; height: number; source: "degoog" | "deezer" | "eventim" }`
  - `posterCandidates(e: ConcertEvent): Promise<PosterCandidate[]>` — degoog `GET ${DEGOOG_URL}/api/search?q=<act year tour|venue|city>&type=images`; if `decodeBraveSource(thumb)` differs from `imageUrl`, use the thumbnail as `imageUrl`.
  - `autoPick(e: ConcertEvent, c: PosterCandidate[]): PosterCandidate | null` — title names act + year + (tour or venue or city) and image portrait or square.
  - `deezerPicture(artist: string): Promise<string | null>` — exact name match, most fans, `picture_xl`.
  - `findPoster(e: ConcertEvent): Promise<"eventim" | "degoog" | "deezer" | "none">` — order: Eventim image of the snapshot, autoPick, Deezer; sets `posterSearchedAt` whatever the result.
  - `runPosterJob(limit = 40): Promise<{ repaired: number; found: number }>` — first repair (events with `posterId` whose poster doc is missing → Eventim re-download, else clear `posterSearchedAt`), then `findPoster` for events without poster and `posterSearchedAt == null`.

- [ ] **Step 1: Write failing tests** (port `test_artwork.py`, `test_posters.py`):

```ts
it("decodeBraveSource returns the real source url", () => { /* Medialore fixture thumb -> expected url */ });
it("uses the thumbnail when degoog pairs it with another hit's image", async () => { /* Our Mirage / Billy Joel case */ });
it("autoPick rejects landscape images", () => { /* 1200x600 -> null */ });
it("falls back to the Deezer picture with most fans", async () => { /* two exact-name artists */ });
it("search is off without DEGOOG_URL but Eventim image still works", async () => { /* no degoog fetch */ });
it("runPosterJob repairs a missing poster doc first", async () => { /* posterId set, doc deleted -> re-downloaded */ });
it("does not search an event twice", async () => { /* posterSearchedAt set -> skipped */ });
```

- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(concerts): poster search, Deezer fallback and repair`

### Task 9: Stats

**Files:**
- Create: `apps/server/src/tunelore/concerts/stats.ts`
- Test: `apps/server/test/tunelore/concerts/stats.test.ts`

**Interfaces:**
- Consumes: `ConcertModel`, `ConcertEventModel`, `venueKey`, `cityKey`.
- Produces: `concertStats(userId): Promise<{ perYear: { year: number; count: number }[]; topArtists: Ranked[]; topVenues: Ranked[]; topCities: Ranked[]; topSongs: { song: string; artist: string; count: number }[]; songsHeard: number }>`, `Ranked = { name: string; count: number }`. Only `completed` entries. Port `stats.py` incl. tapes excluded and "E-Werk (Erlangen)" disambiguation.

- [ ] **Step 1: Write failing tests**

```ts
it("merges venue spellings across providers", async () => { /* "E-Werk Köln"/Köln + "E-Werk"/Cologne -> one row count 2 */ });
it("appends the city when two venues share a name", async () => { /* E-Werk Köln + E-Werk Erlangen -> "E-Werk (Erlangen)" */ });
it("excludes tape songs from most-heard", async () => {});
it("ignores planning and dropped entries", async () => {});
```

- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(concerts): statistics`

### Task 10: setlist.fm attended import

**Files:**
- Create: `apps/server/src/tunelore/concerts/importSetlistfm.ts`
- Test: `apps/server/test/tunelore/concerts/import-setlistfm.test.ts`

**Interfaces:**
- Consumes: `getSetlistfmClient`, `fromSetlistfmBill`, `trackConcert`, `runPosterJob`, settings `concerts`.
- Produces:
  - `importAttended(userId, username: string, now: Date): Promise<{ imported: number; skipped: number }>` — port `integrations/imports/setlistfm.py`: one completed concert per venue+date; festival stages grouped by city+date with only attended acts; skip when the user already tracks a concert on the same date + `cityKey`. Sets `setlistfmLastImportAt`. Queues `runPosterJob()` without awaiting.
  - `runScheduledSetlistfmImports(now?: Date): Promise<void>` — every user with `setlistfmAuto && setlistfmUsername`.

- [ ] **Step 1: Write failing tests**

```ts
it("imports one concert per venue and date", async () => { /* setlistfm_attended.json -> expected count from Medialore test */ });
it("groups festival stages by city and date with attended acts only", async () => {});
it("skips a show already tracked on the same date and city", async () => {});
it("second run imports nothing", async () => { /* imported 0 */ });
```

- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(concerts): setlist.fm attended import`

### Task 11: Medialore zip import

**Files:**
- Create: `apps/server/src/tunelore/concerts/importMedialore.ts`
- Test: `apps/server/test/tunelore/concerts/import-medialore.test.ts` (build zips in the test with `fflate.zipSync`)

**Interfaces:**
- Consumes: models, `ConcertPosterModel`, `fflate.unzipSync`.
- Produces:
  - `class MedialoreImportError extends Error {}` (bad zip, missing `manifest.json`, wrong `format`/`version`).
  - `importMedialoreZip(userId, zip: Uint8Array): Promise<ImportSummary>`, `ImportSummary = { imported: number; updated: number; skipped: number; entriesByStatus: Record<ConcertStatus, number>; posters: number; warnings: string[] }`.
- Rules: spec §6.2. Field map snake_case → camelCase (`end_date`→`endDate`, `hidden_venues`→`hiddenVenues`, `eventim_listed`→`eventimListed`, `setlistfm_venue_id`→`setlistfmVenueId`, `poster_source_url`→`posterSourceUrl`, `poster_searched_at`→`posterSearchedAt`, `setlists_checked_at`→`setlistsCheckedAt`, `setlists_last_updated`→`setlistsLastUpdated`, `tour_name`→`tourName`, `ticket_url`→`ticketUrl`, `venue_name`→`venueName`, `is_festival`→`isFestival`). Status map `Planning`→planning, `Completed`→completed, `Dropped`→dropped, other → planning. Upcoming Eventim events: nothing to store for the TlEvent link (Task 12 matches by `ev_<productId>_` prefix at sync time).

- [ ] **Step 1: Write failing tests**

```ts
it("imports entries, events and posters", async () => {
  const s = await importMedialoreZip(u._id, zip([concert("eventim", "123", "Completed", { poster: true })]));
  expect(s).toMatchObject({ imported: 1, updated: 0, posters: 1, entriesByStatus: { completed: 1 } });
});
it("second run changes nothing", async () => { /* imported 0, updated 0 (unchanged), counts equal */ });
it("keeps stored setlists when they are newer", async () => {});
it("maps unknown status to planning", async () => { /* "In progress" -> planning */ });
it("missing poster file is a warning, entry still imported", async () => {});
it("empty setlists object imports fine", async () => {});
it("rejects a wrong format", async () => expect(importMedialoreZip(u._id, zip([], { format: "x" }))).rejects.toThrow(MedialoreImportError));
it("one broken concert does not stop the rest", async () => { /* missing event.date -> skipped 1, imported 1 */ });
```

- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(concerts): Medialore zip import`

### Task 12: Discovery hook, scheduler, routes

**Files:**
- Create: `apps/server/src/tunelore/concerts/discovery.ts`, `apps/server/src/tunelore/concerts/routes.ts`
- Modify: `apps/server/src/tunelore/events/sync.ts`, `apps/server/src/tunelore/scheduler.ts`, `apps/server/src/tunelore/routes.ts` (`router.use("/concerts", concertsRouter)`), `apps/server/src/tunelore/feeds.ts` (`EventFeedItem.going: boolean`)
- Test: `apps/server/test/tunelore/concerts/discovery.test.ts`, `apps/server/test/tunelore/concerts/routes.test.ts`, extend `apps/server/test/tunelore/scheduler.test.ts`

**Interfaces:**
- Consumes: everything above; `authCookie`, `makeUser`, supertest `app`.
- Produces:
  - `applyDiscovery(found: TlEvent[], searchedOk: boolean): Promise<{ updated: number; delisted: number }>` — for tracked upcoming `eventim:*` events: match `TlEvent.id` prefix `ev_<productId>_`; update date/time/venue/coords; when `searchedOk` and no match for an event whose headliner was searched, set `eventimListed = false`; a match sets it back to `true`. Called from `syncUserEvents` after the Eventim fetch with `!hadError` and the `searched` artist ids.
  - Scheduler: three new `withLock` jobs (setlists 04:00, posters 04:30, setlist.fm import 04:45).
  - Routes (all `logged`, zod-validated), base `/tunelore/concerts`:

| Method + path | Body / query | Response |
|---|---|---|
| `GET /` | — | `listMine` result |
| `GET /search` | `query, city?, nearby=1, page=1` | `searchConcerts` result |
| `POST /track` | `{ snapshot }` or `{ eventId }` (discovered TlEvent id) | `ConcertEntry` |
| `PATCH /entries/:id` | `updateEntry` patch | `ConcertEntry` / 404 |
| `DELETE /entries/:id` | — | 204 / 404 |
| `GET /events/:key` | — | `getDetail` / 404 |
| `POST /events/:key/refresh` | — | `{ result }`, 429 on `too-soon` |
| `POST /events/:key/hide-stage` | `{ venueId }` | 204 |
| `GET /events/:key/posters` | — | `PosterCandidate[]`, 503 when degoog off |
| `POST /events/:key/poster` | `{ imageUrl }` or multipart `file` (multer memory, 10 MB) | `{ posterUrl }`, 400 on bad image |
| `GET /posters/:id.webp` | — | image/webp, `Cache-Control: public, max-age=31536000, immutable`; no auth (img tags) |
| `GET /stats` | — | `concertStats` |
| `POST /import/setlistfm` | `{ username }` | `{ imported, skipped }`, 503 without key |
| `POST /import/medialore` | multipart `file` (multer memory, 200 MB) | `ImportSummary`, 400 on `MedialoreImportError` |
| `GET /status` | — | `{ setlistfm: boolean, degoog: boolean }` |

- [ ] **Step 1: Write failing tests**

```ts
it("skipped sync never delists", async () => { /* applyDiscovery([], false) -> eventimListed stays true */ });
it("delists only after a successful search", async () => { /* applyDiscovery([], true) -> false */ });
it("updates the date of a tracked event", async () => {});
it("POST /track twice returns the same entry", async () => {});
it("refresh returns 429 within 5 minutes", async () => {});
it("poster upload over 10 MB is rejected with 413", async () => {});
it("medialore import with wrong format returns 400", async () => {});
it("routes require login", async () => { /* no cookie -> 401 */ });
it("scheduler registers the three concert jobs", () => {});
```

- [ ] **Step 2–4:** FAIL → implement → PASS; then full server suite `pnpm --filter @your_spotify/server test` → PASS; oxfmt/oxlint per Global Constraints → clean.
- [ ] **Step 5: Commit** `feat(concerts): discovery hook, jobs and REST routes`

### Task 13: Client — API, My concerts, add dialog, "I'm going"

**Files:**
- Create: `apps/client/src/tunelore/concerts/api.ts`, `MyConcerts.tsx`, `AddConcertDialog.tsx`, `status.ts`, `status.test.ts`
- Modify: `apps/client/src/tunelore/types.ts`, `ConcertsPage.tsx` (tabs), `EventRow.tsx` ("Going" badge from `going`), `EventDetailSheet.tsx` ("I'm going")

**Interfaces:**
- Consumes: Task 12 routes.
- Produces: `concertsApi` (one function per route, typed with mirrored DTOs in `types.ts`: `ConcertListItemDto`, `ConcertDetailDto`, `SearchResultDto`, `ImportSummaryDto`, `ConcertStatsDto`); `status.ts`: `statusLabel(s: ConcertStatus): "Planning" | "Went" | "Dropped"`, `isAwaitingAnswer(item: ConcertListItemDto, now: Date): boolean` (planning and last day < today).
- `ConcertsPage` tabs: "Near you" (current content unchanged), "My concerts", "Stats" (placeholder until Task 15); tab in URL `?tab=mine|stats`.

- [ ] **Step 1: Write failing test** `status.test.ts`: `isAwaitingAnswer` true for planning on yesterday, false for completed, false for planning today.
- [ ] **Step 2:** `pnpm --filter @your_spotify/client test -- status` → FAIL. **Step 3: Implement** helpers + UI. **Step 4:** PASS; client oxfmt/oxlint clean; `pnpm --filter @your_spotify/client build` ok.
- [ ] **Step 5: Commit** `feat(concerts): my concerts tab, add dialog and I'm going`

### Task 14: Client — detail page

**Files:**
- Create: `ConcertDetailPage.tsx`, `SetlistBlock.tsx`, `PosterPicker.tsx`, `setlists.ts`, `setlists.test.ts`
- Modify: `apps/client/src/App.tsx` (route `/concerts/:key`)

**Interfaces:**
- Consumes: `concertsApi`, `ics.ts` (existing).
- Produces: `groupSetlists(setlists: Setlists, hidden: string[]): { day: string; stages: { venueId: string; venue: string; acts: { name: string; songs: SongDto[] }[] }[] }[]` (festival day → stage → act; single show = one day, one stage).
- Page content per spec §5 (poster, title, date, venue, lineup, "Not on Eventim anymore" badge, setlists, status/rating/notes, "Refresh setlist", "Find poster" picker with upload, `.ics`, setlist.fm attribution + logo from Medialore `src/static/img/setlistfm-logo.svg` copied to `apps/client/public/`).

- [ ] **Step 1: Failing test** `setlists.test.ts`: festival with 2 days, 3 stages, one hidden → 2 days, 2 stages total; single show → 1 day 1 stage.
- [ ] **Step 2–4:** FAIL → implement → PASS; build ok.
- [ ] **Step 5: Commit** `feat(concerts): concert detail page`

### Task 15: Client — stats, home, settings

**Files:**
- Create: `ConcertStats.tsx`, `DidYouGoCard.tsx`, `apps/client/src/tunelore/settings/ConcertsSettings.tsx`
- Modify: `design/UpcomingConcertsCard.tsx`, `design/upcoming.ts`, `design/upcoming.test.ts`, `scenes/Settings/Settings.tsx` (tab `{ url: "/settings/concerts", label: "Concerts" }` via `conditionalEntry(…, !isPublic)` + route)

**Interfaces:**
- Produces: `mergeUpcoming(tracked: ConcertListItemDto[], discovered: EventFeedItem[], max: number): UpcomingCardItem[]` — tracked first (soonest), then discovered not already tracked.
- Settings tab: setlist.fm username + auto switch (settings patch) + "Import attended" (shows result); "Import from Medialore" file input → shows `ImportSummaryDto` (imported/updated/skipped, per status, posters, warnings). Disabled hints from `GET /status`.

- [ ] **Step 1: Failing test** in `upcoming.test.ts`: tracked items come first; a discovered event already tracked is not repeated; `max` respected.
- [ ] **Step 2–4:** FAIL → implement → PASS; build ok.
- [ ] **Step 5: Commit** `feat(concerts): stats tab, home card and settings`

### Task 16: Visual QA, docs, PR

**Files:**
- Modify: `docker-compose.tunelore.yml` (commented `SETLISTFM_API_KEY`, `DEGOOG_URL`), `README.md` (Concerts section, env vars, setlist.fm attribution note)

- [ ] **Step 1:** Visual QA per memory `tunelore-dev-setup` (playwright-core + @sparticuz/chromium in scratchpad, no `bypassCSP`, `/accounts` mocked non-empty, made-up artists/venues): My concerts, detail single show, detail festival, Stats, add dialog, Settings → Concerts at 1280 and 390 px. Fix what looks broken; screenshots stay in the scratchpad.
- [ ] **Step 2:** Full checks: server + client tests, oxfmt (both apps, CI commands), oxlint, client build → all clean.
- [ ] **Step 3: Commit** `docs(concerts): env vars and README`
- [ ] **Step 4:** Push `feat/concert-tracking`, `gh pr create --repo xinput/tunelore` (not draft). PR body: summary, env vars to set (`SETLISTFM_API_KEY`, `DEGOOG_URL`), "merge only after Medialore release 1 (export) is live", post-merge steps for the user: set env, upload the Medialore zip in Settings → Concerts, compare summaries.
