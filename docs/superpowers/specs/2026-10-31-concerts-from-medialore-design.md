# Concert Tracking moves from Medialore to Tunelore — Design Spec

Date: 2026-10-31
Status: approved in conversation, not implemented
Repos: `xinput/tunelore` (new feature), `xinput/medialore` (export, then removal)

## 1. Goal

Concert tracking leaves Medialore and is rebuilt in Tunelore, next to
the concert discovery that Tunelore already has (Eventim, Ticketmaster,
JamBase, radius filter, push alerts, `ConcertsPage`, ICS).

This reverses the decision of 2026-10-08 ("tracking lives in Almanac,
discovery stays in Tunelore", Affine "Medialore – Concert Tracking").
Reason: most building blocks already live in Tunelore.

The stacks differ (Medialore: Django, Postgres, Celery, templates;
Tunelore: Express, Mongo, React). This is a port of behaviour, not a
move of code.

Success means:

- Every concert of the user in Medialore shows up in Tunelore with the
  same status, rating, notes, dates, setlists, hidden stages and poster.
- Running the import twice changes nothing the second time.
- Medialore has no concert code, tables, tasks or settings left after
  release 2.
- No data is lost: Medialore tables are dropped only after the user
  confirms the import.

## 2. Decisions

| Topic | Decision |
|---|---|
| Scope | Medialore parity, minus the concert calendar (Tunelore ICS covers it) and minus the weekly "Refresh Eventim concerts" task (Tunelore discovery sync covers it). |
| Users | Feature is per user. Only one Medialore user has concerts; the import goes to the logged-in Tunelore account. |
| Data model | Shared event + per-user entry (like Medialore): `tl_concert_events`, `tl_concerts`. Not fields on `TlEvent` (discovery cache, overwritten by sync; past shows have none). |
| Posters | WebP bytes in Mongo, `tl_concert_posters`. Tunelore's server has no data volume; a missing volume wiped Medialore posters (2026-10-09). |
| Image processing | `sharp` (new server dependency). Uploads via existing `multer`. |
| Search area | Reuses `settings.events.lat/lon/radiusKm`. No separate home city, no Nominatim. |
| Migration transport | Zip export download in Medialore, zip upload in Tunelore Settings. No host commands, no network link between the apps (Medialore is internal only). |
| Medialore removal | Two releases: 1 = export + hide UI + stop tasks, tables kept; 2 = delete code + drop tables after the user confirms the import. |
| Schedules | Setlist sync 04:00, poster search 04:30, via `apps/server/src/tunelore/scheduler.ts`. |
| Config | `SETLISTFM_API_KEY` or `SETLISTFM_API_KEY_FILE`, `DEGOOG_URL`. Both optional; missing ones turn their feature off. |

## 3. Data model (Tunelore)

### 3.1 `tl_concert_events` (shared)

One document per event, for all users.

| Field | Type | Notes |
|---|---|---|
| `key` | string, unique | `eventim:<productId>` or `setlistfm:<id>`. Never changes source. |
| `source` | `"eventim"` \| `"setlistfm"` | |
| `sourceId` | string | Eventim productId or setlist.fm id |
| `title` | string | "Band - Tour", fallback "Band @ Venue" for setlist.fm |
| `date`, `endDate` | string `YYYY-MM-DD`, nullable end | |
| `time` | string `HH:MM` or null | Unknown time means 20:00 local |
| `isFestival` | boolean | |
| `hiddenVenues` | string[] | setlist.fm venue ids hidden as "not part of this event" |
| `venueName`, `city`, `country` | string | country ISO-2 or "" |
| `lat`, `lon` | number or null | |
| `setlistfmVenueId` | string | |
| `artists` | `{ name, mbid?, headliner }[]` | |
| `tourName`, `ticketUrl`, `info` | string | |
| `eventimListed` | boolean | false once a successful discovery sync no longer returns it |
| `posterId` | ObjectId or null | → `tl_concert_posters` |
| `posterSourceUrl` | string | |
| `posterSearchedAt` | Date or null | poster search runs once per event |
| `setlists` | object | same shape as Medialore `ConcertEvent.setlists` |
| `setlistsCheckedAt`, `setlistsLastUpdated` | Date or null | |

### 3.2 `tl_concerts` (per user)

| Field | Type | Notes |
|---|---|---|
| `userId` | ObjectId | |
| `eventKey` | string | → `tl_concert_events.key` |
| `status` | `"planning"` \| `"completed"` \| `"dropped"` | |
| `score` | number 0–10 or null | Medialore scale, kept |
| `notes` | string | |
| `startDate`, `endDate` | Date or null | completed: show start / 23:00 on last day |
| `createdAt` | Date | |

Index unique on `(userId, eventKey, startDate)`; repeats are separate
rows like in Medialore.

### 3.3 `tl_concert_posters`

`{ _id, data: Buffer (WebP), width, height, updatedAt }`. Served at
`/tunelore/concerts/posters/:id.webp?v=<updatedAt>`, cached 1 year.

### 3.4 Link to discovery

Upcoming Eventim concerts link to `TlEvent` documents whose `id` starts
with `ev_<productId>_` (Tunelore stores one `TlEvent` per artist).

## 4. Server

New module `apps/server/src/tunelore/concerts/`:

| File | Purpose | Ported from (Medialore) |
|---|---|---|
| `setlistfm.ts` | API client: artist mbid search, setlist search, setlists by venue+date and city+date, `/user/{name}/attended` | `app/providers/setlistfm.py` |
| `snapshot.ts` | Snapshot from an Eventim product/`TlEvent` or a setlist.fm bill; festival detection; headliner rank (act named in tour, has tour, song count); titles | `concerts/snapshot.py`, `text.py`, `display.py`, migrations 0069/0070 |
| `search.ts` | Combined search: Upcoming via Tunelore `events/eventim.ts`, Past via setlist.fm; area filter (radius, `nearby=0` off), setlist.fm up to 5 pages filtered locally | `concerts/search.py`, `geo.py` |
| `setlists.ts` | Nightly sync at +1/3/7/14/30 days after last day; manual refresh, once per 5 min per event; replace only when setlist.fm `lastUpdated` is newer; festivals by city+date | `concerts/sync.py`, `refresh.py` |
| `posters.ts` | Eventim image download; degoog image search with the Brave-thumbnail decode fix; auto-pick rules (act + year + tour/venue/city, portrait/square); Deezer artist fallback; upload (10 MB, image types, scaled to 1200 px WebP); nightly search (40 per run) + repair; download allowlist | `concerts/posters.py`, `artwork.py` |
| `stats.ts` | Per year, top artists, top venues (venue key + city key merging, exonyms), top cities, most-heard songs (tapes excluded), songs heard live | `concerts/stats.py`, `text.py` |
| `importSetlistfm.ts` | Attended import: one completed concert per venue+date, festival stages grouped by city+date with attended acts only, skip shows tracked on same date+city; once or scheduled | `integrations/imports/setlistfm.py` |
| `importMedialore.ts` | Zip import, §6 | — |
| `routes.ts` | REST under `/tunelore/concerts/*`, existing session auth | `views/concerts.py` |

Changes elsewhere:

- `events/sync.ts`: after each run, update snapshots linked to tracked
  upcoming concerts (date, time, venue). If the run succeeded and a
  linked Eventim event is gone, set `eventimListed = false`. A failed
  provider call never changes snapshots.
- `models.ts`: the three schemas.
- `scheduler.ts`: setlist sync 04:00, poster search 04:30, scheduled
  setlist.fm import.
- `env.ts`: `SETLISTFM_API_KEY(_FILE)`, `DEGOOG_URL`.
- `routes.ts` (tunelore): mount the concerts router.
- `docker-compose.tunelore.yml` + README: the new optional env vars.

## 5. Client

All under `apps/client/src/tunelore/concerts/`, reusing `RadarPage`,
`MonthGroups`, `EventRow`, `EventDetailSheet`.

- Concerts page, three tabs:
  - **Near you**: today's discovery list; tracked rows get a "Going" badge.
  - **My concerts**: upcoming (soonest first), then past (newest first,
    grouped by year); search button opens the add dialog.
  - **Stats**: concerts per year (bars), top artists, venues, cities,
    most-heard songs.
- Add dialog: Upcoming (Eventim) and Past (setlist.fm) sections, area
  chip "Near you" removable. Tracking sets status from the date: past
  → completed with show start and 23:00 end; upcoming → planning, no
  dates.
- `EventDetailSheet`: "I'm going" tracks the discovered event.
- Detail page `/concerts/:key`: poster, title, date, venue, lineup,
  "Not on Eventim anymore" badge; setlists (single show: list;
  festival: day → stage → act, "Not part of this event" per stage);
  status, rating, notes; "Refresh setlist"; poster picker (search
  results + upload); `.ics` download via `ics.ts`; setlist.fm
  attribution and logo.
- Home: `UpcomingConcertsCard` shows tracked upcoming concerts first
  (date badge on the poster), then fills with discovered ones. "Did you
  go?" card for planning concerts whose date has passed.
- Settings → new "Concerts" tab: setlist.fm username + "Import
  attended" (once or scheduled); "Import from Medialore" upload with
  result summary.
- Dates follow the user's existing Tunelore date format helpers
  (`dates.ts`).

## 6. Data migration

### 6.1 Export (Medialore release 1)

Preferences → Import/Export → "Export concerts" downloads
`medialore-concerts-<YYYY-MM-DD>.zip` for the logged-in user and shows
a summary (concerts, entries per status, posters).

```
manifest.json
posters/<file>.webp
```

```json
{
  "format": "medialore-concerts",
  "version": 1,
  "exportedAt": "2026-11-01T10:00:00Z",
  "medialoreVersion": "2.0.31",
  "concerts": [
    {
      "item": { "media_id": "…", "source": "eventim", "title": "…" },
      "entries": [
        { "status": "Completed", "score": 8.5, "notes": "", "start_date": "…", "end_date": "…", "created_at": "…" }
      ],
      "event": { "...": "every ConcertEvent field except item and poster" },
      "poster": "posters/1234.webp"
    }
  ]
}
```

`entries` holds every `Concert` row of the user for the item, repeats
included. `poster` is null when no file exists on disk.

### 6.2 Import (Tunelore)

Settings → Concerts → upload (`multer`, zip ≤ 200 MB), into the
logged-in account:

1. Reject unknown `format` or `version` with a clear message.
2. Upsert `tl_concert_events` by `key` (`<source>:<media_id>`).
   Imported fields win, except setlists: stored ones are kept when
   their `setlistsLastUpdated` is newer.
3. Upsert `tl_concerts` by `(userId, eventKey, startDate)`. Status map:
   Planning → planning, Completed → completed, Dropped → dropped,
   anything else → planning. Score as is.
4. Store posters unchanged in `tl_concert_posters`. A missing file is a
   warning; the nightly poster search fills it later.
5. Link upcoming Eventim events to `TlEvent` (§3.4).
6. Each concert is its own unit: a bad entry is skipped with a
   warning, the rest continues.
7. Show imported / updated / skipped counts, entries per status,
   posters stored, warnings.

### 6.3 Verification

The user compares the Tunelore import summary with the Medialore export
summary. Medialore release 2 starts only after the user confirms.

## 7. Medialore removal

### 7.1 Release 1 — export and hide

- Export button (§6.1).
- Hidden in the UI: concert media type in search, add, nav and library
  filters; home "Upcoming concerts" rail, "Did you go?" card and the
  `concerts` home section; Statistics "Concerts" section; setlist.fm
  import card; Preferences "Concert search area".
- Celery beat off: "Sync concert setlists", "Find concert posters",
  "Refresh Eventim concerts", scheduled setlist.fm imports.
- Concert detail pages and poster URLs stay reachable by direct link,
  for checking against Tunelore.
- Models, tables, code unchanged.

### 7.2 Release 2 — delete

After the user confirms the import:

- Delete `app/concerts/`, `providers/setlistfm.py`,
  `providers/eventim.py` (if unused outside concerts),
  `integrations/imports/setlistfm.py`, `events/calendar/concert.py`,
  `views/concerts.py`, concert templates, `repair_concert_posters`,
  `static/img/setlistfm-logo.svg`, concert URLs, tasks, form, admin,
  signal, dashboard and query branches, `MediaTypes.CONCERT`, concert
  tests and mock data.
- Remove `SETLISTFM_API*` and `DEGOOG_URL` from settings and docs.
- Migrations: delete concert `Item` and `Concert` rows, drop
  `ConcertEvent`; drop the user concert preference fields
  (added by users migrations 0061 and 0062); remove
  `concerts` from stored home section orders. Irreversible; the
  release 1 zip is the backup.
- Host step for the user (not run by Claude): delete
  `db/media/concerts/` on the Medialore host.
- Docs: Medialore README/docs, Affine "Medialore – Concert Tracking",
  memory `almanac-concert-prod-steps` (obsolete; `DEGOOG_URL` and the
  setlist.fm key move to Tunelore).

### 7.3 Order

1. Medialore release 1.
2. Tunelore concerts feature (one or more PRs).
3. User sets the env vars on Tunelore, imports the zip, verifies.
4. Medialore release 2.

## 8. Error handling

- Missing setlist.fm key: Past search, setlist sync and setlist.fm
  import off; the UI says why. Missing `DEGOOG_URL`: poster search off;
  Eventim images and uploads still work.
- Provider timeouts, 5xx and 429 never change stored data; jobs log
  and retry on the next run.
- Delisting only after a successful discovery sync without the event.
- Poster downloads only from an allowlist: Eventim image hosts
  (`/obj/mam/`, `/obj/media/`), the degoog proxy, Deezer.
- Uploads: 10 MB, image MIME types only.

## 9. Testing

- Server (Vitest + mongodb-memory-server): port the Medialore cases per
  module with the same fixtures as JSON (`setlistfm_setlists_rammstein`,
  `setlistfm_event_gelsenkirchen`, `setlistfm_artists_rammstein`,
  festival day pages, attended). Must cover: headliner rank (Paleface
  Swiss / Static Dress case), festival detection, title rules, sync
  offsets and `lastUpdated` rule, venue-key merging, Brave-thumbnail
  decode, poster auto-pick rules, delisting only on successful sync,
  import idempotency (second run: 0 imported, 0 changed).
- Client (Vitest): status from date, setlist grouping, stats shaping,
  home card ordering.
- Medialore (pytest): export manifest shape, poster files, repeats;
  release 2 migration test.
- Visual QA: Playwright with mocked API (Tunelore setup), My concerts,
  detail (single + festival), Stats, add dialog, Settings → Concerts, at
  1280 and 390 px.
- CI: scoped `oxfmt` check and `oxlint` on the new Tunelore paths.

## 10. Out of scope

- Concert calendar feed in Tunelore (ICS per concert only).
- Weekly Eventim refresh with change messages.
- "Make headliner" button (offered in Medialore, never built).
- Multi-user import mapping.
