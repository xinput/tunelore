# Manual Concerts and the concertarchives.org Bookmarklet — Design Spec

Date: 2026-11-04
Status: approved in conversation, not implemented
Repo: `xinput/tunelore`

## 1. Goal

Some concerts the user attended are on concertarchives.org but not on
setlist.fm, for example
<https://www.concertarchives.org/concerts/underground-festival-2010>
(Asking Alexandria, Dance Gavin Dance, Face, In Fear, Underground
Cologne, 2010-04-14). Tunelore can only track concerts from Eventim and
setlist.fm, so these concerts cannot be tracked at all.

Success means:

- The user can track any concert by typing its details into Tunelore.
- On a concertarchives.org concert page, one bookmark click opens that
  form in Tunelore with the details already filled in.
- A tracked manual concert behaves like any other concert: status,
  rating, notes, poster, stats, and setlists once setlist.fm has them.

## 2. Why not a server-side integration

concertarchives.org has no public API. Every server request gets a
Cloudflare managed challenge (`HTTP 403`, `cf-mitigated: challenge`),
checked 2026-11-04 with curl and WebFetch. A headless browser to pass
the challenge is fragile and heavy and likely breaks the site's terms.
The user's own browser passes the challenge, so the bookmarklet reads
the page there and hands the data to Tunelore through the URL.

## 3. Decisions

| Topic | Decision |
|---|---|
| Source | New `ConcertSource` value `"manual"`. |
| Key | `manual:ca-<slug>` when the form was filled from concertarchives (slug from the concert URL), so a second user tracking the same concert reuses the shared event. Otherwise `manual:<random id>` (12 hex chars). |
| Existing key on create | `manual:ca-<slug>` already present: reuse the stored event unchanged (first user's details win) and add the entry. |
| Editing | Details of `manual` events can be edited after saving. Eventim and setlist.fm events stay read-only. |
| Country | Stored as `""` from concertarchives (the page has a country name, not an ISO-2 code). The setlist sync fills it from setlist.fm when it finds a match (`applyVenue`). |
| Setlists | No new code: `syncEvent` already searches setlist.fm by act, date and city for events without `setlistfmVenueId`. |
| Act names | concertarchives disambiguates names with a suffix like `Face (US)`. The parser strips a trailing ` (XX)` / ` (XXX)` of capital letters, so setlist.fm search finds the act. |
| Headliner | First performer in the JSON-LD order. The user can change it in the form. |
| Festival | Prefilled true only when the title contains "festival" (case-insensitive). The user can change it. |
| Fixture | Tests use the page's JSON-LD block as a JSON fixture, not the full saved page. |

## 4. Server

### 4.1 Types

`types.ts`: `ConcertSource = "eventim" | "setlistfm" | "manual"`. New
field on `ConcertEvent`: `sourceUrl: string` (default `""`), the
concertarchives page the details came from. Old documents read as `""`.

### 4.2 Snapshot

`snapshot.ts`: `fromManual(input, key)` builds a `Snapshot` from the form
input with `base()` defaults, `source: "manual"`, `sourceId` = key
without the prefix, `eventimListed: false`.

### 4.3 Routes

`keyParam` accepts `manual:` keys.

`POST /tunelore/concerts/manual` (logged in). Body (zod):

```ts
{
  title: string (1..200, trimmed),
  date: "YYYY-MM-DD",
  endDate?: "YYYY-MM-DD" (>= date),
  venueName: string (1..200),
  city: string (0..100),
  isFestival: boolean,
  artists: { name: string (1..200), headliner: boolean }[] (1..100),
  sourceUrl?: https://www.concertarchives.org/concerts/<slug>
}
```

The key follows §3. The route calls `trackConcert` and runs `syncEvent`
in the background (`inBackground("setlists", …)`), and answers with the
entry like `POST /track`. Exactly one artist must be headliner; if none
is marked the first one is.

`PUT /tunelore/concerts/events/:key/manual` (logged in) takes the same
body without `sourceUrl`. It answers 404 for an unknown key and 400 for
a non-manual event. It replaces title, dates, venue, city, festival flag
and artists, keeps setlists, and clears `setlistfmVenueId` when date or
venue changed so the next sync searches again.

### 4.4 Untouched

`resolveSnapshot` returns `null` for `manual:` keys (a manual event is
never re-resolved). Discovery and `promoteFestival` skip it already
through their source checks. Stats, posters, entries, ICS work by event
key and need no change.

## 5. Client

- `AddConcertDialog`: an "Enter by hand" link below the search results.
  It closes the dialog and navigates to `/concerts/new`.
- New page `/concerts/new` (`ManualConcertPage.tsx`): form with title,
  date, optional end date, venue, city, festival switch and an act list
  (add, remove, reorder up/down, headliner radio). If the URL has
  `?ca=<base64url JSON>`, the form starts with those values and shows
  "From concertarchives.org". Save posts to `/manual` and opens the new
  concert's detail page.
- `ConcertDetailPage`: for `manual` events an "Edit details" button opens
  the same form (prefilled, saves with `PUT`); a "concertarchives.org"
  link when `sourceUrl` is set.
- Settings → Concerts: a "Concert Archives bookmarklet" row with a link
  to drag to the bookmarks bar, built with `window.location.origin`, and
  one sentence on how to use it.

## 6. Bookmarklet

`apps/client/src/tunelore/concerts/concertArchives.ts` holds a pure
function `parseConcertArchives(jsonLd: string[]): ManualConcertDraft | null`
(the texts of the page's JSON-LD script blocks; no DOM needed)
and `bookmarkletHref(origin: string): string`.

The parser:

1. Parses each text (skipping invalid JSON) and takes the first object
   with `@type` `MusicEvent`.
2. Reads `name` → title, `startDate` / `endDate` (endDate dropped when
   equal), `location.name` → venue, the first comma part of
   `location.address` → city, `performer[].name` → acts (suffix
   stripped, first = headliner), `url` → `sourceUrl`.
3. Returns `null` when no `MusicEvent` or no `startDate` is found.

`bookmarkletHref` serialises the parser with `Function.prototype.toString`
into a `javascript:` URL. It collects the texts of `script[type="application/ld+json"]` and
runs the parser on them; on `null` it
shows `alert("No concert found on this page")`; otherwise it opens
`<origin>/concerts/new?ca=<base64url JSON>` in a new tab. Base64url
keeps umlauts and slashes intact.

## 7. Error handling

- Parser finds nothing: alert in the bookmarklet, no tab opens.
- Bad or tampered `?ca=` value: the form starts empty and shows "Could
  not read the concert data"; nothing is saved without the user.
- Server validation errors: 400 with the zod message; the form shows it.
- Background setlist sync failure: logged by `syncEvent`, retried by the
  nightly run as for other events.

## 8. Testing

- Server (Vitest + mongodb-memory-server): create manual concert; the
  same `ca-` slug twice from two users gives one event and two entries;
  validation errors; `PUT` on a manual event updates fields; `PUT` on a
  setlist.fm event answers 400; `keyParam` accepts `manual:` keys.
- Client (Vitest, node env): `parseConcertArchives` on the Underground 2010 JSON-LD fixture gives
  title, date 2010-04-14, no end date, venue "Underground", city
  "Cologne", acts `Asking Alexandria` (headliner), `Dance Gavin Dance`,
  `Face`, `In Fear`; no `MusicEvent` or invalid JSON gives `null`; draft encode and
  decode round-trip with umlauts.
- Manual check after deploy: the bookmarklet on the real page in the
  user's browser.

## 9. Out of scope

- Importing a whole concertarchives profile or list.
- Posters from the page's `image` (it is the band's Spotify image, not a
  poster); the existing poster search and upload apply.
- Other sites; the form covers them by hand.
