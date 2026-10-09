# Tunelore Affinity Playlist — Design Spec

Date: 2026-10-09
Status: implemented on branch `feat/affinity-playlist`

## 1. Goal

Turn "Create playlist" on the Affinity page into a stored playlist that works
like the Weekly Radar playlist:

- The first save creates a private Spotify playlist named
  `Tunelore <User1> x <User2>` with a fixed Tunelore "Affinity" cover.
- Tunelore stores the playlist id. Later saves for the same set of users
  replace the tracks of that playlist instead of creating a new one.
- Updates happen only on demand (a button). There is no schedule.

Success means:

- Saving the same set of users twice gives one playlist, same Spotify id and
  link, with fresh tracks.
- A preset interval ("This month") means "this month as of the update", not
  the dates of the first save.
- The playlist gets the Affinity cover. A failed cover upload never blocks the
  track write.

## 2. Decisions

| Topic | Decision |
|---|---|
| Identity | One playlist per owner + set of selected users. Mode, interval and count are settings of that playlist, not part of its identity. |
| Visibility | Private (`createPrivatePlaylist`), like Weekly. |
| Cover | One fixed image for every affinity playlist (`affinity/cover.jpg`), no per-pair rendering. |
| Updates | On demand only. Scheduled refresh is out of scope for now. |
| Existence check | Same rule as Weekly v0.1.19: write to the stored id; create a new playlist only when none is stored or Spotify answers 404. No `playlist-read-private` scope. |
| Upstream dialog | "Add to playlist" (Create / Add to existing) stays as a secondary action. |

## 3. Existing pieces reused

- `getCollaborativeBestSongs` (`database/queries/collaborative.ts`) for the
  ranking.
- `SpotifyAPI.createPrivatePlaylist`, `replacePlaylist`,
  `setPlaylistDescription`, `setPlaylistCover` (`tools/apis/spotifyApi.ts`).
- Cover upload pattern of `weekly/playlist.ts` (versioned, `?inline` JPEG,
  failure logged and retried on the next update). Scope `ugc-image-upload`
  already exists since v0.1.22.
- `affinityAllowed` middleware for access to other users' data.
- Interval presets of the client (`services/intervals.ts`): `Today`,
  `This week`, `This month`, `This year`, `All`, plus `custom`.

## 4. Data model

New collection `tl_affinity_playlists`:

```ts
interface AffinityPlaylist {
  _id: ObjectId;
  ownerId: ObjectId;          // user whose Spotify account holds the playlist
  userIds: ObjectId[];        // all users incl. owner, sorted by string id
  key: string;                // userIds.join(",") — unique with ownerId
  playlistId: string;         // Spotify id
  name: string;               // last written name
  interval:
    | { type: "preset"; name: "Today" | "This week" | "This month" | "This year" | "All" }
    | { type: "custom"; start: Date; end: Date };
  mode: "average" | "minima";
  nb: number;                 // 10–200, default 50
  coverVersion: number | null;
  lastBuiltAt: Date | null;
  lastTrackCount: number;
  createdAt: Date;
}
```

Index: unique `{ ownerId: 1, key: 1 }`.

The owner is always part of `userIds` (the Affinity page always includes the
current user).

## 5. Server

### 5.1 Module

New folder `apps/server/src/tunelore/affinity/`:

- `interval.ts` — `resolveInterval(spec, users, now)`. Presets use the same
  date-fns calls as the client (`startOfToday`, `startOfWeek`, `startOfMonth`,
  `startOfYear`) in the server `TZ`. `All` starts at the earliest
  `firstListenedAt` of the selected users. `custom` returns its stored dates.
- `name.ts` — `affinityPlaylistName(owner, others)`:
  - owner first, others sorted by username (case-insensitive);
  - 2–4 users: `Tunelore Anna x Ben x Cleo`;
  - 5+ users: `Tunelore Anna x Ben +3`;
  - trimmed to Spotify's 100-character limit.
- `description.ts` — `Shared taste · Average · This month · Updated Fri 9 Oct`
  (custom: `12 Mar – 4 Apr 2026`).
- `playlist.ts` — `writeAffinityPlaylist(doc, spotify, uris, now)`, the
  Weekly write flow:
  1. use `doc.playlistId`, or create a private playlist;
  2. replace tracks; on 404 for a stored id create a new one and retry once;
  3. set name and description (`PUT /playlists/{id}` with `name` and
     `description`; extend `setPlaylistDescription` into
     `setPlaylistDetails(id, { name?, description? })`);
  4. upload the cover if `coverVersion !== AFFINITY_COVER_VERSION`; log and
     continue on failure.
- `cover.jpg` — 640×640 JPEG, < 256 KB, imported with `?inline`.
- `store.ts` — CRUD for `tl_affinity_playlists`.

Track writes above 100 URIs: `replacePlaylist` with the first 100, then
`POST /playlists/{id}/items` in chunks of 100 (reuse
`handleAddIdsToPlaylist`).

Tracks: `getCollaborativeBestSongs(userIds, start, end, mode, nb)`, then drop
tracks of artists in the owner's ignored list (`tl_untracked_artists`). The
ignored filter runs before the limit, so the query asks for `nb + 50` and the
result is cut to `nb`.

An empty result answers 422 `{ reason: "no_tracks" }` and does not touch the
playlist.

### 5.2 Routes

All under `/tunelore/affinity`, `logged`, Spotify client attached:

| Method | Path | Body / result |
|---|---|---|
| `GET` | `/playlists` | List of the current user's affinity playlists with usernames resolved. |
| `POST` | `/playlists` | `{ userIds, interval, mode, nb }` → create or update the playlist for that user set; returns the stored doc. |
| `POST` | `/playlists/:id/build` | Update with the stored settings (used by the list). |
| `DELETE` | `/playlists/:id` | Forget the stored playlist. Spotify is not touched. |

- `userIds` must be accounts the owner may compare with (`affinityAllowed`
  rules); unknown ids answer 400.
- Concurrent updates of the same playlist: an in-memory guard keyed by
  owner + user set (one server process); a second request while one runs
  answers 409. (The named `Lock` class only queues, so it cannot answer 409.)
- Spotify errors answer 400 `{ spotifyStatus }`, like `/tunelore/play`.
  403 on the cover is logged only.

## 6. Client

### 6.1 Affinity → Songs result

Above the list, replacing the lone `AddToPlaylist`:

- No stored playlist for this user set: primary button
  **Save as Tunelore playlist**. Hint below: `Tunelore Anna x Ben · private`.
- Stored playlist exists: primary button **Update "Tunelore Anna x Ben"**,
  plus **Open in Spotify** and `Updated 3 days ago`.
- Secondary: the existing **Add to playlist** dialog (unchanged).

The button sends the current page selection (preset name from the URL query,
`mode`, `nb` = `DEFAULT_PLAYLIST_NB`) and stores it as the playlist settings.
A custom interval shows the note "Custom dates stay fixed on update."

Feedback: snackbar "Playlist updated · 50 tracks" or the Spotify error, like
the Weekly card.

### 6.2 Affinity page → "Your affinity playlists"

Card below the selection form, hidden when the list is empty. One row per
playlist:

- name, `Average · This month`, last update;
- **Update** (uses stored settings), **Open** (Spotify link via the existing
  `links.ts` handoff), **Forget** (confirm dialog: "Tunelore stops updating
  this playlist. It stays in Spotify.").

Mobile (≤ 900px): rows stack like the Affinity result rows of v0.1.8.

### 6.3 API client

`tunelore/api.ts`: `affinityPlaylists()`, `saveAffinityPlaylist(body)`,
`buildAffinityPlaylist(id)`, `forgetAffinityPlaylist(id)`.

## 7. Cover

- Fixed image `apps/server/src/tunelore/affinity/cover.jpg`, 640×640.
- Design, matching Weekly Radar: dark background, Tunelore emblem and
  wordmark top left, title "AFFINITY" small caps over "Match" in the
  teal→blue gradient, two overlapping rings (radar style) with the
  overlap filled by the gradient, caption "Shared taste · Updated on demand".
- Built as HTML with Manrope/Inter, rendered with playwright-core +
  @sparticuz/chromium, exported as JPEG quality ~85.
- Source HTML kept in the repo: `docs/covers/affinity.html`. The Weekly
  cover's source is not recreated (only its JPEG exists).
- `AFFINITY_COVER_VERSION = 1`; bump after changing the JPEG.

## 8. Tests

- `name.test.ts`: ordering, 2/3/4/5+ users, 100-char cut, unicode names.
- `interval.test.ts`: each preset in a fixed `TZ`, `All` uses the earliest
  `firstListenedAt`, custom passes through.
- `playlist.test.ts`: create when none stored; reuse stored id; 404 →
  recreate once; other errors rethrow; >100 tracks split; cover upload only
  when version differs; cover failure does not fail the write.
- Route test: same user set in a different order maps to the same doc;
  409 while locked; 422 on empty result; ignored artists filtered.
- Client: button label switches between Save and Update for a known set.

## 9. Out of scope

- Scheduled refresh (could later reuse the Weekly tick).
- Per-pair covers or avatars.
- Public or collaborative playlists.
- Albums/Artists affinity results (Songs only).
- Notifying the other users that a playlist exists.

## 10. Open risks

- A user removes the playlist from their library: Tunelore keeps updating it
  (same trade-off as Weekly). "Open in Spotify" lets them re-add it.
- `This week` early in the week can yield few shared tracks; the 422 path
  covers an empty result, a thin one is written as is.
- Server and client `TZ` may differ, so a preset can resolve a few hours
  apart from what the page showed.
