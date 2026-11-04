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
- When no exact setlist exists, the closest setlist concertarchives
  shows is kept as a clearly marked "probable setlist".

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
| Exact setlists | No new code: `syncEvent` already searches setlist.fm by act, date and city for events without `setlistfmVenueId`. concertarchives has no setlists of its own; an exact setlist there is a setlist.fm one. |
| Probable setlists | concertarchives shows, per act without an exact setlist, setlist.fm's closest setlist from another show ("An exact setlist wasn't found. Here is their closest one (from 04/27/2010)…"). The bookmarklet imports these with `probable: true`. The concert page labels them "Probable setlist · from <date>" with the setlist.fm link. Any real setlist from the sync replaces one (`merge` already replaces a stored setlist whose `last_updated` is older; probable ones store `""`). Exact setlists shown on concertarchives are skipped by the bookmarklet; the sync brings them with full data. |
| Transport | Draft JSON goes in the URL fragment `#ca=<base64url JSON>`, never sent to a server, so setlists do not hit URL length limits. |
| Act names | concertarchives disambiguates names with a suffix like `Face (US)`. The parser strips a trailing ` (XX)` / ` (XXX)` of capital letters, so setlist.fm search finds the act. |
| Headliner | First performer in the JSON-LD order. The user can change it in the form. |
| Festival | Prefilled true only when the title contains "festival" (case-insensitive). The user can change it. |
| Fixtures | The page's JSON-LD block (JSON) and the `/concert_setlists/799735` response (HTML, 2 KB), both from Underground 2010; not the full saved page. |

## 4. Server

### 4.1 Types

`types.ts`: `ConcertSource = "eventim" | "setlistfm" | "manual"`. New
field on `ConcertEvent`: `sourceUrl: string` (default `""`), the
concertarchives page the details came from. Old documents read as `""`.
New optional field on `ParsedSetlist`: `probable?: boolean` (absent =
real setlist).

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
  sourceUrl?: https://www.concertarchives.org/concerts/<slug>,
  probableSetlists?: {
    act: string,            // must be one of artists[].name
    date: "YYYY-MM-DD",     // the other show's date
    url: https://www.setlist.fm/setlist/<...>.html,
    songs: string[] (1..100, each 1..200)
  }[] (0..100)
}
```

Each probable setlist is stored as a `ParsedSetlist` under its act name:
`probable: true`, `setlist_id` = last hex part of the setlist.fm URL,
`url`, `date`, `venue_id: ""`, `venue_name: ""`, `tour: ""`,
`last_updated: ""`, one set `{ name: "", encore: 0 }` with plain songs.
When the shared event already exists, probable setlists are only added
for acts that have no setlist yet.

The key follows §3. The route calls `trackConcert` and runs `syncEvent`
in the background (`inBackground("setlists", …)`), and answers with the
entry like `POST /track`. Exactly one artist must be headliner; if none
is marked the first one is.

`PUT /tunelore/concerts/events/:key/manual` (logged in) takes the same
body without `sourceUrl`. It answers 404 for an unknown key and 400 for
a non-manual event. It replaces title, dates, venue, city, festival flag
and artists, keeps setlists (probable ones of removed acts are dropped), and clears `setlistfmVenueId` when date or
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
  `#ca=<base64url JSON>`, the form starts with those values and shows
  "From concertarchives.org" plus, per act, "Probable setlist from
  <date>, <n> songs" with a remove button. Save posts to `/manual` and opens the new
  concert's detail page.
- `SetlistBlock`: a setlist with `probable: true` gets the label
  "Probable setlist · from <date>" and its setlist.fm link, in the
  muted style; songs render as usual.
- `ConcertDetailPage`: for `manual` events an "Edit details" button opens
  the same form (prefilled, saves with `PUT`); a "concertarchives.org"
  link when `sourceUrl` is set.
- Settings → Concerts: a "Concert Archives bookmarklet" row with a link
  to drag to the bookmarks bar, built with `window.location.origin`, and
  one sentence on how to use it.

## 6. Bookmarklet

`apps/client/src/tunelore/concerts/concertArchives.ts` holds:

- `parseConcertArchives(jsonLd: string[]): ManualConcertDraft | null`,
  pure, on the texts of the page's JSON-LD script blocks.
- `parseProbableSetlists(root: ParentNode): ProbableSetlist[]`, on the
  parsed `/concert_setlists/<id>` response.
- `encodeDraft` / `decodeDraft` (base64url JSON, UTF-8 safe).
- `bookmarkletHref(origin: string): string`.

The concert parser:

1. Parses each text (skipping invalid JSON) and takes the first object
   with `@type` `MusicEvent`.
2. Reads `name` → title, `startDate` / `endDate` (endDate dropped when
   equal), `location.name` → venue, the first comma part of
   `location.address` → city, `performer[].name` → acts (suffix
   stripped, first = headliner), `url` → `sourceUrl`.
3. Returns `null` when no `MusicEvent` or no `startDate` is found.

The setlist parser walks `dl.setlists-container` `dt`/`dd` pairs:

1. Act = the `dt strong` text without the trailing ` setlist:`.
2. Kept only when the `dd` has a `.text-warning` matching
   `closest one (from MM/DD/YYYY)`; date converted to ISO.
3. Songs = `dd ol li` texts; url = `dd .setlist-fm-link a` href.
4. "Setlist not available for:" and exact setlists are skipped.

`bookmarkletHref` serialises the functions with
`Function.prototype.toString` into a `javascript:` URL. When clicked it:

1. Runs the concert parser on the `script[type="application/ld+json"]`
   texts; on `null` shows `alert("No concert found on this page")` and
   stops.
2. Finds the concert id in the page (`/concert_setlists/(\d+)`), fetches
   `/concert_setlists/<id>?data%5Bajax_request%5D=true` same-origin with
   the browser's session, parses it with `DOMParser` and runs the setlist
   parser. A failed fetch or missing id leaves the setlists empty.
3. Opens `<origin>/concerts/new#ca=<base64url JSON>` in a new tab.

The tab is opened with `window.open` before the fetch (then its
`location` is set), so popup blockers allow it.

## 7. Error handling

- Parser finds nothing: alert in the bookmarklet, no tab opens.
- Setlist fetch fails: the form opens without probable setlists.
- Bad or tampered `#ca=` value: the form starts empty and shows "Could
  not read the concert data"; nothing is saved without the user.
- Server validation errors: 400 with the zod message; the form shows it.
- Background setlist sync failure: logged by `syncEvent`, retried by the
  nightly run as for other events.

## 8. Testing

- Server (Vitest + mongodb-memory-server): create manual concert; the
  same `ca-` slug twice from two users gives one event and two entries;
  validation errors; `PUT` on a manual event updates fields; `PUT` on a
  setlist.fm event answers 400; `keyParam` accepts `manual:` keys.
- Client (Vitest): `parseConcertArchives` on the Underground 2010 JSON-LD fixture gives
  title, date 2010-04-14, no end date, venue "Underground", city
  "Cologne", acts `Asking Alexandria` (headliner), `Dance Gavin Dance`,
  `Face`, `In Fear`; no `MusicEvent` or invalid JSON gives `null`; draft encode and
  decode round-trip with umlauts. `parseProbableSetlists` on the
  `/concert_setlists/799735` fixture gives two probable setlists:
  Asking Alexandria from 2010-04-27 with 7 songs (`A Prophecy` first,
  `When Everyday's the Weekend` with the apostrophe decoded) and Dance
  Gavin Dance from 2010-04-16 with 10 songs; Face (US) and In Fear give
  none. That test file runs in `happy-dom` (`// @vitest-environment
  happy-dom`, new client devDependency); the others stay in node.
- Server: probable setlists are stored with `probable: true`; a later
  `merge` with a real setlist for that act replaces it.
- Manual check after deploy: the bookmarklet on the real page in the
  user's browser.

## 9. Out of scope

- Importing a whole concertarchives profile or list.
- Exact setlists from concertarchives (the setlist.fm sync covers them).
- Posters from the page's `image` (it is the band's Spotify image, not a
  poster); the existing poster search and upload apply.
- Other sites; the form covers them by hand.
