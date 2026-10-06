# Tunelore Weekly — Blended Recommendations — Design Spec

Date: 2026-10-06
Status: draft, awaiting review
Builds on: `2026-10-05-weekly-playlist-design.md`

## 1. Goal

The "for you" part of the weekly playlist gives the same tracks on every
build. The current Last.fm step is deterministic: same top 5 seeds, same
summed `match` ranking, same top 2 tracks per artist, and only tracks the
user *played* in the last 90 days are skipped.

This change makes the recommendations vary from build to build while the
strongest matches stay the most likely, by:

1. Adding Deezer as a second similar-artist source.
2. Blending both sources into one weighted artist score.
3. Picking artists and tracks by weighted random sampling.
4. Skipping artists the user already knows well.
5. Letting the user block artists from recommendations ("Ignore artist").

Success means:

- Two builds in a row with unchanged listening data give clearly different
  recommendation sections (most tracks differ).
- Artists the user plays at or above the Radar threshold never appear in the
  recommendation section.
- The build still fills the section when one of the two sources is missing or
  failing.
- An ignored artist never appears in the recommendation section again, and
  the user can ignore an artist straight from the list of last build's
  recommendations.

## 2. Decisions taken during brainstorming

| Topic | Decision |
|---|---|
| Variety | Weighted random sampling (option B). No hard exclusion of earlier weeks' recommendations, so no new stored state. |
| Second source | Deezer only (no API key). ListenBrainz needs MusicBrainz IDs and has no top-tracks call; deferred. |
| Known artists | Skipped: artists with plays ≥ Radar `scope.playThreshold` within `scope.windowDays`, plus blacklisted artists. |
| Seeds | Top 15 artists of the last 28 days (was 5), weighted by plays. |
| Recommendation blacklist | Reuse the "Do not track" list (`tl_untracked_artists`). One list means "ignore this artist": no release/concert alerts and no recommendations. UI label becomes "Ignore artist". |

## 3. Scoring

Seeds: top 15 primary artists of the last 28 days with play counts
(blacklisted plays excluded, as today). Seed weight
`w(seed) = plays(seed) / plays(top seed)`, so the top seed has weight 1.

Per seed, each source gives a list of similar artists with a similarity in
[0, 1]:

- Last.fm `artist.getSimilar` (limit 20): `match` as returned.
- Deezer `/artist/{id}/related` (up to 20, ordered, no score):
  `sim = 1 - rank / length`, rank starting at 0.

Candidates are keyed by `normalizeText(name)`. Score:

```
score(a) = Σ over sources Σ over seeds  w(seed) × sim(source, seed, a)
if both sources named a (for any seed): score(a) × 1.5
```

Dropped before sampling: the seeds themselves, known artists (§2) and
ignored artists (§5, matched by normalized name).

## 4. Picking

`weightedSample(items, n, random)` draws `n` distinct items without
replacement, each with probability proportional to its weight
(Efraimidis–Spirakis: key = `random() ^ (1 / weight)`, take the `n` largest
keys). `random` is injected; production uses `Math.random`.

1. Sample `ceil(remaining / 2) + 5` artists (extra, because some do not
   resolve on Spotify).
2. For each sampled artist, in sample order, load up to 10 top tracks:
   Deezer `/artist/{id}/top?limit=10` when the artist has a Deezer id (from
   `related`), else Last.fm `artist.getTopTracks`.
3. Drop tracks the user played in the last 90 days (by `trackKey`, as today),
   then sample 2 with equal weight.
4. Resolve each on Spotify with `searchTracks` + `pickSpotifyMatch` (exact
   artist and title, studio version preferred, as today). Skip played or
   already taken Spotify ids, and tracks whose primary Spotify artist id is
   ignored (catches names that differ between sources).
5. Stop at `remaining` tracks.

## 5. Ignore artist (recommendation blacklist)

The existing "Do not track" list (`tl_untracked_artists`: `userId`,
Spotify `artistId`, `artistName`, `at`; routes `GET /tunelore/artists/untracked`,
`POST`/`DELETE /tunelore/artists/:id/untrack`) gains a second meaning: the
artist is never recommended. No schema or route change.

- **Build:** `recommendTracks` gets the ignored set (`ids` and normalized
  `names`) and applies it in §3 (names) and §4 step 4 (ids).
- **Last recommendations:** each successful build stores
  `weekly.lastRecommended: { artistId, artistName }[]` (distinct primary
  Spotify artists of the recommendation tracks, in playlist order). It is
  returned with the settings like the other `weekly` fields and is not
  writable through the settings PATCH.
- **Weekly card:** a "Recommended last build" list under the existing
  controls, one row per artist with an "Ignore" button. Ignoring calls the
  existing untrack route and removes the row; the next build skips the
  artist. Rows for already ignored artists are hidden. The list is collapsed
  to 10 rows with "Show all".
- **Labels:** the artist menu entry "Do not track" becomes "Ignore artist"
  (undo: "Stop ignoring"). The "Untracked artists" card becomes "Ignored
  artists" with help text "No release or concert alerts, and never
  recommended." Restore works as today.

## 6. Components

All in `apps/server/src/tunelore/weekly/`.

- `deezer.ts` (new): Deezer client.
  - `searchArtist(name)`: `/search/artist?q=<name>&limit=5`, returns the first
    result whose `normalizeText(name)` equals the query's, else `null`.
    (The top search hit is not always the right artist.)
  - `related(id)`: `/artist/{id}/related?limit=20` → `{ id, name }[]`.
  - `topTracks(id)`: `/artist/{id}/top?limit=10` → `{ title, artist }[]`.
  - Sequential requests with at least 120 ms between them (Deezer allows
    50 per 5 s). An error object in a 200 body (`{"error":{"code":…}}`)
    becomes `DeezerError`. Code 800 ("no data") counts as an empty result.
- `lastfm.ts`: keeps the client (`createLastfmClient`, `LastfmError`) and
  `pickSpotifyMatch`. `rankSimilarArtists` and `similarTracks` are removed;
  their tests move to the new modules. `similarArtists` uses `limit=20`.
- `similar.ts` (new, pure): `blendArtists(input)` implements §3;
  `weightedSample(items, n, random)` implements §4.
- `recommend.ts` (new): `recommendTracks(input, deps)` replaces
  `similarTracks`. Input: seeds with plays, known artist keys, played set,
  limit. Deps: `lastfm | null`, `deezer | null`, `spotify` (search),
  `random`.
- `sources.ts`: `topArtistNames` becomes `topArtists(userId, days, limit,
  now)` returning `{ name, plays }[]`. New `knownArtistKeys(userId, now)`
  returns normalized names of artists at/above the Radar threshold within the
  window, plus blacklisted artists (via the existing play-count query used by
  `watchlist.ts`).
- `run.ts`: calls `recommendTracks` with both clients and the ignored set.
  Runs the step when at least one client exists. `WeeklyDeps` gains `deezer`
  and `random`. Stores `weekly.lastRecommended` with `lastBuiltAt`.
- `untracked.ts`: new `ignoredArtists(userId)` → `{ ids, names }`.
- Client: `WeeklyPlaylistCard.tsx` (list + Ignore), `UntrackedArtists.tsx`
  and `ArtistContextMenu.tsx` (labels).

The `WeeklySource` value stays `"recommendation"`; the mixer, playlist writer
and description are unchanged.

## 7. Error handling

- Both clients get a 10 s fetch timeout (`AbortSignal.timeout`). This also
  closes the deferred "no Last.fm fetch timeout" item.
- A source failing for one seed or one artist is logged at warn and skipped.
  Last.fm error 6 and Deezer code 800 are skipped silently.
- A source with no client (no `LASTFM_API_KEY`) is left out; the other one
  carries the step. Deezer is always on.
- When the step yields fewer tracks than `remaining`, the existing fallback
  (forgotten favourites, then unplayed Radar tracks) fills the rest.

## 8. Request budget

Per build, worst case: 15 Last.fm `getSimilar` + 15 Deezer search + 15 Deezer
`related` + about 20 top-track calls + Spotify searches for about 40 tracks.
About 65 non-Spotify calls, roughly 10–15 s with the gaps. Fine for a weekly
job.

## 9. Testing

- `similar.test.ts`: seed weights, rank-based Deezer similarity, the 1.5×
  agreement bonus, seeds and known artists dropped; `weightedSample` returns
  distinct items, is deterministic with a seeded `random`, never exceeds `n`
  or the item count, and favours high weights over many draws.
- `deezer.test.ts` (`stubFetch`): name-matched search pick, `related` and
  `top` parsing, code 800 → empty, other error → `DeezerError`, request gap.
- `recommend.test.ts` with fake clients: blends both sources; works with only
  Deezer and only Last.fm; skips played tracks and known artists; stops at
  `limit`; different `random` gives a different selection.
- `sources.test.ts`: `topArtists` play counts; `knownArtistKeys` honours the
  threshold, window and blacklist.
- `run.test.ts`: ignored artists are skipped; `weekly.lastRecommended` is
  stored after a successful build and left unchanged after a failed one.
- `settings.test.ts`: `lastRecommended` cannot be set through the PATCH.
- Client: Weekly card renders the list, hides ignored artists, and "Ignore"
  calls the untrack route.

## 10. Out of scope

- ListenBrainz.
- Excluding earlier weeks' recommendations (would need stored history).
- Other UI changes. The playlist description text stays as it is.
