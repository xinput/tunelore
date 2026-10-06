# Weekly Blended Recommendations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the deterministic Last.fm step of the weekly playlist with a blended Last.fm + Deezer recommender that samples by weight, skips known and ignored artists, and lets the user ignore recommended artists from Settings.

**Architecture:** New pure scoring/sampling module (`similar.ts`), a Deezer client (`deezer.ts`) beside the Last.fm client, and an orchestrator (`recommend.ts`) that replaces `similarTracks`. Ignoring reuses the "Do not track" list (`tl_untracked_artists`). Each build stores `weekly.lastRecommended`, shown in the Weekly card with an "Ignore" button.

**Tech Stack:** Node/Express + TypeScript, Mongoose, Vitest (server with mongodb-memory-server; client in node env), React + MUI.

**Spec:** `docs/superpowers/specs/2026-10-06-weekly-recommendations-blend-design.md`

## Global Constraints

- Setup: `export PATH=~/.local/bin:$PATH` (pnpm via corepack). If `pnpm` is missing: `corepack enable --install-directory ~/.local/bin`.
- Server tests: `cd apps/server && npx vitest run <path>`. Client tests: `pnpm --filter @your_spotify/client test`.
- Format only Tunelore paths, from the repo root: `apps/client/node_modules/.bin/oxfmt -c apps/dev/.oxfmtrc.json apps/server/src/tunelore apps/server/test apps/client/src/tunelore`. Never reformat upstream files. `apps/client/node_modules/.bin/oxlint apps/server apps/client` must show no errors (existing warnings are fine).
- Type check: `cd apps/server && npx tsc --noEmit -p .` and `cd apps/client && npx tsc --noEmit -p .`.
- Commit as `xinput <xinput@proton.me>` (`git -c user.name=xinput -c user.email=xinput@proton.me commit …`). Never copy the author from HEAD. End each message with `Claude-Session: <session link>`.
- Never bump versions by hand. Push to `main` only at the end (Task 8); Release bumps and tags.
- Seeds: top 15 artists of the last 28 days. Seed weight = plays / plays of top seed.
- Last.fm `artist.getSimilar` limit 20; Deezer `related` limit 20, `sim = 1 - rank/length`, rank from 0.
- Agreement bonus ×1.5 when both sources name an artist.
- Sample `ceil(remaining / 2) + 5` artists; up to 10 top tracks per artist; 2 tracks per artist, equal weight; skip tracks played in 90 days.
- Deezer: base `https://api.deezer.com`, ≥ 120 ms between requests, error code 800 = empty result. Both clients: 10 s timeout (`AbortSignal.timeout(10_000)`).
- Known artists: plays ≥ `scope.playThreshold` within `scope.windowDays`, plus blacklisted artists.
- UI copy (exact): menu "Ignore artist" / "Stop ignoring"; card title "Ignored artists"; help "No release or concert alerts, and never recommended."; Weekly list title "Recommended last build"; button "Ignore"; collapse at 10 rows with "Show all".

## Review Focus

1. Same artist spelled differently across sources ("Of Mice & Men" vs "Of Mice and Men", accents) must merge into one candidate and match the known/ignored sets — Task 1 adds `artistKey` and tests it; Task 3 tests the merge.
2. Deezer search whose top hit is a different artist (e.g. "Architects" → id 429675 is not the band) must yield `null`, never a wrong artist — Task 2 test.
3. A user with little or no history (0 seeds) must get an empty recommendation step with no network calls, and the fallback fills the playlist — Task 5 and Task 6 tests.
4. Both sources failing (no `LASTFM_API_KEY`, Deezer down) must still produce a playlist — Task 6 test.
5. Ignoring a never-played artist (no Tunelore artist page, not in the watchlist) must succeed and must not link to a broken artist page — Task 4 test (`untrackArtist` on an unknown artist) and Task 7 (Spotify link, not `ArtistLink`).

---

### Task 1: `artistKey` and Last.fm client tweaks

**Files:**
- Modify: `apps/server/src/tunelore/weekly/normalize.ts`
- Modify: `apps/server/src/tunelore/weekly/lastfm.ts` (client only)
- Test: `apps/server/test/tunelore/weekly/lastfm.test.ts`, new `apps/server/test/tunelore/weekly/normalize.test.ts`

**Interfaces:**
- Produces: `artistKey(name: string): string` — `normalizeText(name)` with `&` and the word `and` treated the same (both removed), spaces collapsed. Used everywhere artists are compared by name (Tasks 3–6).
- Produces: `createLastfmClient(apiKey, opts?: { gapMs?; sleep?; timeoutMs?: number })` — unchanged shape; `similarArtists` sends `limit=20`, `topTracks` keeps `limit=10`; every fetch gets `signal: AbortSignal.timeout(timeoutMs ?? 10_000)`.

- [ ] **Step 1: Write failing tests**
  - `normalize.test.ts` › `artistKey merges & and "and", case and accents`: `artistKey("Of Mice & Men") === artistKey("of mice and men")`; `artistKey("Motörhead") === artistKey("Motorhead")`; `artistKey("Bring Me The Horizon") !== artistKey("Bring Me")`.
  - `lastfm.test.ts` › `similarArtists asks for 20 artists`: stubbed fetch URL has `limit=20` for `artist.getsimilar` and `limit=10` for `artist.gettoptracks`.
  - `lastfm.test.ts` › `passes an abort signal`: the stub sees `init.signal` defined.
- [ ] **Step 2: Run** `npx vitest run test/tunelore/weekly/normalize.test.ts test/tunelore/weekly/lastfm.test.ts` — expect the new tests to FAIL.
- [ ] **Step 3: Implement** `artistKey` in `normalize.ts`; in `lastfm.ts` pass `limit` per method (20 / 10) and the timeout signal.
- [ ] **Step 4: Run** the same command — PASS.
- [ ] **Step 5: Commit** `feat(weekly): artistKey and Last.fm limit/timeout`.

### Task 2: Deezer client

**Files:**
- Create: `apps/server/src/tunelore/weekly/deezer.ts`
- Test: `apps/server/test/tunelore/weekly/deezer.test.ts` (use `stubFetch`/`jsonResponse` from `../helpers`)

**Interfaces:**
- Produces:
  ```ts
  export class DeezerError extends Error { constructor(readonly code: number | string, message: string) }
  export type DeezerArtist = { id: number; name: string };
  export type DeezerClient = {
    searchArtist(name: string): Promise<DeezerArtist | null>;
    related(id: number): Promise<DeezerArtist[]>;
    topTracks(id: number): Promise<{ title: string; artist: string }[]>;
  };
  export function createDeezerClient(opts?: { gapMs?: number; sleep?: (ms: number) => Promise<void>; timeoutMs?: number }): DeezerClient;
  ```
  Endpoints: `/search/artist?q=<name>&limit=5`, `/artist/{id}/related?limit=20`, `/artist/{id}/top?limit=10`. Response lists are under `data`; track artist is `t.artist.name`.

- [ ] **Step 1: Write failing tests**
  - `searchArtist picks the result whose artistKey matches`: data `[{id:429675,name:"Architects UK Tribute"},{id:159126,name:"Architects"}]` → `{id:159126,name:"Architects"}`.
  - `searchArtist returns null when no result matches`: data `[{id:1,name:"Architect"}]` for "Architects" → `null`.
  - `related and topTracks parse data`: `related(159126)` → `[{id:2,name:"While She Sleeps"}]`; `topTracks(159126)` → `[{title:"Machine",artist:"Architects"}]`.
  - `code 800 counts as empty`: body `{"error":{"type":"DataException","message":"no data","code":800}}` with status 200 → `related` resolves `[]`, `searchArtist` resolves `null`.
  - `other errors throw DeezerError`: body `{"error":{"code":4,"message":"Quota limit exceeded"}}` → rejects with `DeezerError` and `code === 4`; HTTP 500 → rejects with `DeezerError`.
  - `waits gapMs between requests`: injected `sleep` called with `120` before the second request, not before the first.
- [ ] **Step 2: Run** `npx vitest run test/tunelore/weekly/deezer.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** `deezer.ts`, mirroring `createLastfmClient`'s sequential-call pattern (counter + sleep), with the 10 s timeout signal.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(weekly): Deezer client`.

### Task 3: Blending and weighted sampling

**Files:**
- Create: `apps/server/src/tunelore/weekly/similar.ts`
- Test: `apps/server/test/tunelore/weekly/similar.test.ts`

**Interfaces:**
- Consumes: `artistKey` (Task 1).
- Produces:
  ```ts
  export type Seed = { name: string; plays: number };
  export type SimilarSource = "lastfm" | "deezer";
  export type SimilarList = { seed: string; source: SimilarSource; artists: { name: string; sim: number; deezerId?: number }[] };
  export type Candidate = { key: string; name: string; score: number; deezerId: number | null };
  export function deezerSim(rank: number, length: number): number;          // 1 - rank/length
  export function blendArtists(input: { seeds: Seed[]; lists: SimilarList[]; exclude: Set<string> }): Candidate[]; // score desc
  export function weightedSample<T>(items: T[], weight: (item: T) => number, n: number, random: () => number): T[];
  ```
  `exclude` holds `artistKey`s (known + ignored); seeds are always excluded. `name` is the first spelling seen; `deezerId` is taken from any Deezer entry. `weightedSample` skips items with weight ≤ 0 and returns at most `min(n, items)` distinct items, ordered by key descending.

- [ ] **Step 1: Write failing tests**
  - `deezerSim`: `deezerSim(0, 20) === 1`, `deezerSim(19, 20) === 0.05`.
  - `weights by seed plays`: seeds `A:10, B:5`; lastfm lists A→`X sim 1`, B→`Y sim 1` → X score 1, Y score 0.5.
  - `bonus when both sources agree`: seed `A:10`; lastfm A→`X 0.4`, deezer A→`X 0.6` → X score `(0.4 + 0.6) * 1.5 = 1.5`; an artist only in lastfm gets no bonus.
  - `merges spellings`: lastfm "Of Mice & Men", deezer "Of Mice and Men" (deezerId 7) → one candidate, `deezerId === 7`, bonus applied.
  - `drops seeds and excluded`: list containing seed A and excluded `artistKey("K")` → neither in result.
  - `weightedSample` cases: returns `n` distinct items; `n` larger than item count returns all positive-weight items; same seeded `random` (simple LCG in the test) → same result twice; over 2,000 runs with weights `[10, 1]` and `n = 1`, the heavy item wins > 80 %.
- [ ] **Step 2: Run** `npx vitest run test/tunelore/weekly/similar.test.ts` — FAIL.
- [ ] **Step 3: Implement** `similar.ts`. Sampling is Efraimidis–Spirakis:
  ```ts
  key = Math.pow(random(), 1 / weight)   // per item, weight > 0
  // sort by key desc, take n
  ```
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(weekly): blend similar artists and weighted sampling`.

### Task 4: Seeds, known artists, ignored artists

**Files:**
- Modify: `apps/server/src/tunelore/weekly/sources.ts` (`topArtistNames` → `topArtists`; add `knownArtistKeys`)
- Modify: `apps/server/src/tunelore/untracked.ts` (add `ignoredArtists`)
- Test: `apps/server/test/tunelore/weekly/sources.test.ts`, `apps/server/test/tunelore/hidden.test.ts` or a new `apps/server/test/tunelore/untracked.test.ts`

**Interfaces:**
- Consumes: `artistKey` (Task 1), `getPlayCounts` (`tunelore/playCounts.ts`), `getSettings`, `UserModel.settings.blacklistedArtists`, `ArtistModel`.
- Produces:
  - `topArtists(userId: Types.ObjectId, days: number, limit: number, now: Date): Promise<Seed[]>` — same query as `topArtistNames` (blacklisted plays excluded), with `plays` = count. `topArtistNames` is removed; update its tests.
  - `knownArtistKeys(userId: Types.ObjectId, now: Date): Promise<Set<string>>` — `artistKey(name)` of artists with plays ≥ `scope.playThreshold` in `scope.windowDays`, plus blacklisted artists' names (from `ArtistModel`).
  - `ignoredArtists(userId: Types.ObjectId): Promise<{ ids: Set<string>; names: Set<string> }>` — from `tl_untracked_artists`; `names` are `artistKey(artistName)`.

- [ ] **Step 1: Write failing tests**
  - `topArtists returns names with play counts, most played first`: plays A×5, B×2 within 28 days → `[{name:"A",plays:5},{name:"B",plays:2}]`; a play 40 days ago does not count.
  - `knownArtistKeys honours threshold and window`: threshold 20 / window 180; A×20 at 10 days ago → included; B×19 → not; C×25 at 200 days ago → not; blacklisted D (0 plays) → included.
  - `ignoredArtists returns ids and keys`: after `untrackArtist(u, "sp1", "Of Mice & Men")` → `ids` has `"sp1"`, `names` has `artistKey("of mice and men")`.
  - `untrackArtist works for an artist that was never watched` (Review Focus 5): user without a watchlist document → resolves, and `listUntrackedArtists` contains it.
- [ ] **Step 2: Run** `npx vitest run test/tunelore/weekly/sources.test.ts test/tunelore/untracked.test.ts` — FAIL.
- [ ] **Step 3: Implement** the three functions.
- [ ] **Step 4: Run** — PASS. (Task 6 fixes `run.ts` compile errors from the rename; until then run only these files.)
- [ ] **Step 5: Commit** `feat(weekly): seeds with plays, known and ignored artist sets`.

### Task 5: `recommendTracks`

**Files:**
- Create: `apps/server/src/tunelore/weekly/recommend.ts`
- Modify: `apps/server/src/tunelore/weekly/lastfm.ts` (remove `rankSimilarArtists`, `similarTracks`, `searchOrEmpty`, `unlessNotFound` if unused; keep client, `LastfmError`, `pickSpotifyMatch`)
- Modify: `apps/server/src/tunelore/weekly/types.ts` (`WeeklyTrack` gains `artistId?: string`)
- Test: new `apps/server/test/tunelore/weekly/recommend.test.ts`; remove the `similarTracks` describe from `lastfm.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4; `pickSpotifyMatch`; `Played` from `sources.ts`.
- Produces:
  ```ts
  export type RecommendInput = {
    seeds: Seed[]; known: Set<string>;
    ignored: { ids: Set<string>; names: Set<string> };
    played: Played; limit: number;
  };
  export type RecommendDeps = {
    lastfm: LastfmClient | null; deezer: DeezerClient | null;
    spotify: Pick<SpotifyAPI, "searchTracks">; random: () => number;
  };
  export async function recommendTracks(input: RecommendInput, deps: RecommendDeps): Promise<WeeklyTrack[]>;
  ```
  Tracks have `source: "recommendation"` and `artistId` = Spotify primary artist id.

Flow (spec §3–4): per seed, collect a Last.fm list (`match` as `sim`) and a Deezer list (`searchArtist` → `related`, `sim = deezerSim`); `blendArtists` with `exclude = known ∪ ignored.names`; `weightedSample(candidates, c => c.score, ceil(limit/2)+5, random)`; per artist load top tracks (Deezer when `deezerId`, else Last.fm), drop `played.keys`, `weightedSample(tracks, () => 1, 2, random)`, resolve via `searchTracks` + `pickSpotifyMatch`, skip `played.ids`, taken ids and `ignored.ids` of the primary artist; stop at `limit`. Per-seed / per-artist errors: `logger.warn` and continue; `LastfmError` code 6 silent. Spotify search errors: warn, treat as no match.

- [ ] **Step 1: Write failing tests** (fake clients built from `vi.fn`; seeded `random`)
  - `blends both sources and returns up to limit`: two seeds, both fakes return candidates → result length = `limit`, all `source === "recommendation"`, each has `artistId`.
  - `works with only Deezer` and `works with only Last.fm`: other dep `null` → non-empty result.
  - `one source throwing still yields tracks`: lastfm `similarArtists` rejects with `Error("boom")` → Deezer candidates still used.
  - `skips known, ignored and played`: candidate K in `known`, I in `ignored.names`, track whose Spotify artist id is in `ignored.ids`, track key in `played.keys` → none in result.
  - `different random gives a different selection`: 30 equal candidates, limit 4, two different seeds → results differ.
  - `no seeds means no calls` (Review Focus 3): `seeds: []` → `[]`, no fake was called.
- [ ] **Step 2: Run** `npx vitest run test/tunelore/weekly/recommend.test.ts` — FAIL.
- [ ] **Step 3: Implement** `recommend.ts`; remove the old Last.fm ranking code and its tests.
- [ ] **Step 4: Run** `npx vitest run test/tunelore/weekly/recommend.test.ts test/tunelore/weekly/lastfm.test.ts` — PASS.
- [ ] **Step 5: Commit** `feat(weekly): blended recommendTracks replaces similarTracks`.

### Task 6: Wire into the build; store `lastRecommended`

**Files:**
- Modify: `apps/server/src/tunelore/models.ts` (`weekly.lastRecommended`), `apps/server/src/tunelore/settings.ts` (`weeklyDefaults`, `setWeeklyState`, `flatten`), `apps/server/src/tunelore/weekly/run.ts`
- Test: `apps/server/test/tunelore/weekly/run.test.ts`, `apps/server/test/tunelore/settings.test.ts`

**Interfaces:**
- Consumes: `recommendTracks` (Task 5), `topArtists`, `knownArtistKeys`, `ignoredArtists` (Task 4), `createDeezerClient` (Task 2).
- Produces:
  - `TlSettings["weekly"].lastRecommended: { artistId: string; artistName: string }[]`, default `[]`; Mongoose sub-schema `[{ artistId: String, artistName: String, _id: false }]`.
  - `setWeeklyState(userId, fields: { playlistId?; lastBuiltAt?; lastAttemptAt?; lastRecommended?: { artistId: string; artistName: string }[] })`.
  - `WeeklyDeps` gains `deezer: DeezerClient | null; random: () => number`. `defaultWeeklyDeps()` uses `createDeezerClient()` and `Math.random`.
  - `settingsPatchSchema.weekly` stays strict: `lastRecommended` is not accepted.

`flatten` currently recurses into arrays (`weekly.lastRecommended.0.artistId`); arrays must be leaf values. In `buildForUser`: run the recommendation step when `(deps.lastfm || deps.deezer) && remaining > 0`, with seeds `topArtists(userId, 28, 15, now)`; after a successful write, store `lastBuiltAt` and `lastRecommended` together = distinct `artistId`s of mixed tracks with `source === "recommendation"`, playlist order.

- [ ] **Step 1: Write failing tests**
  - `settings.test.ts` › `setWeeklyState stores lastRecommended as an array`: stored value deep-equals `[{artistId:"x",artistName:"X"}]`.
  - `settings.test.ts` › `PATCH rejects weekly.lastRecommended`: `settingsPatchSchema.safeParse({ weekly: { lastRecommended: [] } }).success === false`.
  - `run.test.ts` › `stores lastRecommended after a successful build`: fake Deezer returns one related artist with top tracks → `weekly.lastRecommended` lists that artist's Spotify id and name.
  - `run.test.ts` › `keeps lastRecommended when the build fails`: preset `[{artistId:"old",artistName:"Old"}]`, `replacePlaylist` rejects → unchanged.
  - `run.test.ts` › `skips ignored artists`: `untrackArtist(user, "<spotify id>", "Z")`, Deezer suggests Z → no Z track in the playlist.
  - `run.test.ts` › `both sources down still builds from fallback` (Review Focus 4): `lastfm: null`, Deezer fake rejecting everything → playlist written, tracks from top/fallback.
  - Update existing `deps()` in `run.test.ts`: `deezer: null, random: () => 0.5` defaults; update the Last.fm test to the new seeds/limits.
- [ ] **Step 2: Run** `npx vitest run test/tunelore/settings.test.ts test/tunelore/weekly/run.test.ts` — FAIL.
- [ ] **Step 3: Implement** model, settings and `run.ts` changes.
- [ ] **Step 4: Run** full server suite `npx vitest run` and `npx tsc --noEmit -p .` — all PASS.
- [ ] **Step 5: Commit** `feat(weekly): use blended recommendations and store last recommended artists`.

### Task 7: Client — "Recommended last build" and "Ignore artist" labels

**Files:**
- Create: `apps/client/src/tunelore/settings/recommended.ts` (pure helper), `apps/client/src/tunelore/settings/recommended.test.ts`
- Modify: `apps/client/src/tunelore/types.ts` (`WeeklySettings.lastRecommended`), `apps/client/src/tunelore/settings/WeeklyPlaylistCard.tsx`, `apps/client/src/tunelore/settings/UntrackedArtists.tsx`, `apps/client/src/scenes/ArtistStats/ArtistContextMenu/ArtistContextMenu.tsx` (label strings only; upstream file, keep the diff minimal)

**Interfaces:**
- Consumes: settings response `weekly.lastRecommended` (Task 6); existing `tuneloreApi.untrackedArtists()` and `tuneloreApi.untrackArtist(id, name)`.
- Produces: `recommendedRows(list: { artistId: string; artistName: string }[], ignoredIds: Set<string>, showAll: boolean): { rows: typeof list; hiddenCount: number }` — drops ignored, keeps order, caps at 10 unless `showAll`; `hiddenCount` = rows cut by the cap.

UI: under the existing Weekly controls, a "Recommended last build" section (hidden when the list is empty), one `SettingLine` per row: artist name as a link to `https://open.spotify.com/artist/{id}` (not `ArtistLink`; most of these artists have no Tunelore page), right side an "Ignore" button (`aria-label="Ignore <name>"`) that calls `untrackArtist` and then removes the row (add the id to local ignored state; refresh the untracked feed via `mutate`). "Show all" button when `hiddenCount > 0`. Errors: `alertMessage({ level: "error", message: "Could not ignore artist" })`.
Labels: menu "Do not track" → "Ignore artist", its undo → "Stop ignoring"; card title "Ignored artists"; empty and help text use "No release or concert alerts, and never recommended."; button "Track again" → "Stop ignoring".

- [ ] **Step 1: Write failing test** `recommended.test.ts`: 12 rows, ids `a0…a11`, ignored `{a1}` → `showAll=false`: 10 rows, first `a0`, second `a2`, `hiddenCount === 1`; `showAll=true`: 11 rows, `hiddenCount === 0`; empty input → `{ rows: [], hiddenCount: 0 }`.
- [ ] **Step 2: Run** `pnpm --filter @your_spotify/client test` — FAIL.
- [ ] **Step 3: Implement** helper, card section, label changes.
- [ ] **Step 4: Run** client tests and `cd apps/client && npx tsc --noEmit -p .` — PASS. Build `pnpm --filter @your_spotify/client build` succeeds. Visual check with the existing Playwright + @sparticuz/chromium mock setup (Settings → Radar at 390 px and 1280 px): list renders, "Ignore" removes the row, nothing overlaps the bottom tab bar.
- [ ] **Step 5: Commit** `feat(weekly): ignore recommended artists from the Weekly card`.

### Task 8: Docs, verification, release

**Files:**
- Modify: `README.md` (weekly playlist section: Deezer + Last.fm blend, variety, known-artist skip, "Ignore artist"; `LASTFM_API_KEY` stays optional, Deezer needs no key)

- [ ] **Step 1:** Update README.
- [ ] **Step 2:** Full checks: server `npx vitest run`, client tests, both `tsc`, oxfmt on Tunelore paths, oxlint — all clean.
- [ ] **Step 3: Commit** `docs: weekly recommendations blend and Ignore artist`.
- [ ] **Step 4:** `git pull --rebase`, `git push origin main`; watch `gh run list --repo xinput/tunelore` until CI, Release and Docker succeed; then `git pull` (bot bump commit).
- [ ] **Step 5:** Append a dated entry to the Affine page "Tunelore – your_spotify + Spotinews" (version, what shipped, deferred items).
