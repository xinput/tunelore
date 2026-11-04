# Manual Concerts and concertarchives Bookmarklet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Track concerts by hand in Tunelore, prefilled by a bookmarklet from concertarchives.org pages, including marked "probable" setlists.

**Architecture:** A third concert source `manual` reuses the shared event + per-user entry store (`upsertEvent`, `trackConcert`). Two new routes create and edit manual events. The client gets a form page at `/concerts/new` that reads a base64url draft from `#ca=`. The bookmarklet is built from pure parser functions in `concertArchives.ts`.

**Tech Stack:** Express + zod + Mongoose (server), React + MUI + axios (client), Vitest, supertest, mongodb-memory-server, happy-dom (new client devDependency).

**Spec:** `docs/superpowers/specs/2026-11-04-manual-concerts-design.md`

## Global Constraints

- Branch `feat/manual-concerts` from up-to-date `main`; one PR to `xinput/tunelore` (`gh ... --repo xinput/tunelore`), not draft, no session URL in the body.
- Never bump versions by hand.
- oxfmt only Tunelore paths, run from the app dir: server `--check src/tunelore test`, client `--check src/tunelore public/sw.js`; judge by exit code.
- Server tests need `MONGOMS_DOWNLOAD_MIRROR=https://downloads.mongodb.org` if the binary is not cached.
- Keys: `manual:ca-<slug>` for concertarchives drafts, `manual:<12 hex>` otherwise.
- Probable setlists store `probable: true`, `last_updated: ""`, `venue_id: ""`, `venue_name: ""`, `tour: ""`.
- Copy: "Enter by hand", "From concertarchives.org", "Probable setlist · from <date>", "No concert found on this page", "Could not read the concert data", "Edit details".
- Fixtures come from the Underground 2010 page only; never commit the full saved page.

## Review Focus

1. Second user adds the same concertarchives concert → same event, own entry, first user's details kept, probable setlists only fill acts without one.
2. Edit removes an act that has a probable setlist → that setlist is dropped; real setlists of kept acts stay.
3. `#ca=` with umlauts (e.g. "Kölner Dom", "Mötley Crüe") survives encode → URL → decode.
4. Date or venue edited → `setlistfmVenueId` cleared so the sync searches again.
5. `/concerts/new` must not be matched by `/concerts/:key` (static route wins in react-router v7; check in Task 5 by visiting it).

---

### Task 1: Server — manual source, snapshot, store

**Files:**
- Modify: `apps/server/src/tunelore/concerts/types.ts` (source union, `sourceUrl`, `probable?`)
- Modify: `apps/server/src/tunelore/models.ts:426-460` (enum adds `"manual"`, `sourceUrl: { type: String, default: "" }`)
- Modify: `apps/server/src/tunelore/concerts/snapshot.ts` (`base()` gets `sourceUrl: ""`; new `fromManual`)
- Modify: `apps/server/src/tunelore/concerts/store.ts` (new `addProbableSetlists`, `editManualEvent`)
- Create: `apps/server/src/tunelore/concerts/manual.ts` (input type, key, probable → `ParsedSetlist`)
- Test: `apps/server/test/tunelore/concerts/manual.test.ts`

**Interfaces:**
- Produces:
  - `type ManualInput = { title: string; date: string; endDate?: string; venueName: string; city: string; isFestival: boolean; artists: { name: string; headliner: boolean }[]; sourceUrl?: string; probableSetlists?: ProbableInput[] }`
  - `type ProbableInput = { act: string; date: string; url: string; songs: string[] }`
  - `manualKey(sourceUrl: string | undefined): string` — `manual:ca-<slug>` from `https://www.concertarchives.org/concerts/<slug>`, else `manual:` + 12 random hex (`crypto.randomBytes(6)`).
  - `probableSetlist(p: ProbableInput): ParsedSetlist` — `setlist_id` = last `-`-separated part of the URL path without `.html`.
  - `fromManual(input: ManualInput, key: string): Snapshot` — headliner: exactly one; the first marked, else index 0. `mbid: ""`. `setlists` from `probableSetlists`. `eventimListed: false`. endDate equal to date → `null`.
  - `addProbableSetlists(key: string, setlists: Setlists): Promise<void>` — `$set` `setlists.<act>` only where absent (read, filter, update).
  - `editManualEvent(key: string, input: Omit<ManualInput, "sourceUrl" | "probableSetlists">): Promise<ConcertEvent | "not-found" | "not-manual">`

- [ ] **Step 1: Write failing tests** in `manual.test.ts` (unit + memory Mongo):
  - `manualKey("https://www.concertarchives.org/concerts/underground-festival-2010")` → `"manual:ca-underground-festival-2010"`; `manualKey(undefined)` matches `/^manual:[0-9a-f]{12}$/`.
  - `probableSetlist({act:"Asking Alexandria", date:"2010-04-27", url:"https://www.setlist.fm/setlist/asking-alexandria/2010/wedgewood-rooms-portsmouth-england-53d17ba9.html", songs:["A Prophecy"]})` → `setlist_id "53d17ba9"`, `probable true`, `last_updated ""`, `sets[0].songs[0]` `{ name: "A Prophecy", cover: null, with: null, tape: false, info: "" }`.
  - `fromManual` with no headliner marked → `artists[0].headliner === true`, others false; two marked → only the first stays true; `source "manual"`, `sourceId` = key without `manual:`.
  - `addProbableSetlists` keeps an existing act's setlist and adds a missing act.
  - `editManualEvent`: unknown key → `"not-found"`; `setlistfm:` event → `"not-manual"`; manual event with changed date → fields replaced, `setlistfmVenueId ""`, real setlists kept, probable setlist of a removed act dropped.
- [ ] **Step 2: Run** `pnpm --filter @your_spotify/server test -- manual` → FAIL (module missing).
- [ ] **Step 3: Implement** the interfaces above. `editManualEvent` keeps `setlistfmVenueId` when date, endDate and venueName are unchanged.
- [ ] **Step 4: Run** the same command → PASS; `pnpm --filter @your_spotify/server typecheck` → no errors (other `source` switches must still compile).
- [ ] **Step 5: Commit** `feat(concerts): manual concert source and store helpers`.

### Task 2: Server — routes

**Files:**
- Modify: `apps/server/src/tunelore/concerts/routes.ts` (`keyParam` regex `^(eventim|setlistfm|manual):…`, two routes, zod schema)
- Modify: `apps/server/src/tunelore/concerts/search.ts` (`resolveSnapshot`: no change needed; confirm `manual:` falls through to `null`)
- Test: `apps/server/test/tunelore/concerts/routes.test.ts` (new `describe("manual concerts")`)

**Interfaces:**
- Consumes: Task 1 `manualKey`, `fromManual`, `addProbableSetlists`, `editManualEvent`, `ManualInput`.
- Produces: `POST /tunelore/concerts/manual` → entry (`ConcertEntryDto` shape, like `/track`); `PUT /tunelore/concerts/events/:key/manual` → event.

zod `manualSchema`: fields and limits from spec §4.3; `endDate` refine `>= date`; `sourceUrl` regex `^https://www\.concertarchives\.org/concerts/[a-z0-9-]{1,150}$`; `probableSetlists[].url` regex `^https://www\.setlist\.fm/setlist/[^\s]{1,300}\.html$`; refine every `probableSetlists[].act` is in `artists[].name`. PUT uses `manualSchema.omit({ sourceUrl, probableSetlists })` and, like the festival route, 404 when the user does not track the event (`tracks(req, key)`), 400 `{ error: "Only manual concerts can be edited" }` on `"not-manual"`.

POST flow: `key = manualKey(sourceUrl)` → `trackConcert(user._id, fromManual(body, key), now, tzOf(req))` → `addProbableSetlists(key, …)` (covers the existing-event case) → `inBackground("setlists", () => syncEvent(event, now))` with the stored event.

- [ ] **Step 1: Write failing tests:**
  - POST with the Underground body (4 acts, 2 probable setlists, `sourceUrl`) → 200, `status "completed"` (past date), event key `manual:ca-underground-festival-2010`, `setlists["Asking Alexandria"].probable === true`. Stub `fetch` with `stubFetch` returning empty setlist.fm results so the background sync does nothing.
  - Second user POSTs the same `sourceUrl` with title `"Other"` → one `ConcertEventModel` doc, title unchanged, two `ConcertModel` docs.
  - POST with `endDate < date` → 400; with a probable act not in `artists` → 400; with `sourceUrl` on another host → 400.
  - PUT on own manual event → 200 and new title; PUT on a tracked `setlistfm:` event → 400; PUT without tracking → 404.
  - `GET /events/manual:ca-underground-festival-2010` → 200 (keyParam accepts `manual:`).
- [ ] **Step 2: Run** `pnpm --filter @your_spotify/server test -- routes` → new tests FAIL.
- [ ] **Step 3: Implement** routes and schema.
- [ ] **Step 4: Run** server tests (whole suite), typecheck, oxlint + oxfmt from `apps/server` → PASS. Pre-existing hidden-events failures in `hidden.test.ts`/`routes.test.ts` are known on main; compare against `main` before calling a failure new.
- [ ] **Step 5: Commit** `feat(concerts): routes to add and edit manual concerts`.

### Task 3: Client — concertArchives parsers and bookmarklet

**Files:**
- Create: `apps/client/src/tunelore/concerts/concertArchives.ts`
- Create: `apps/client/src/tunelore/concerts/fixtures/underground-2010.jsonld.json` (the JSON-LD block from the saved page)
- Create: `apps/client/src/tunelore/concerts/fixtures/underground-2010-setlists.html` (the `/concert_setlists/799735` response, 2 KB)
- Test: `apps/client/src/tunelore/concerts/concertArchives.test.ts` (node), `concertArchivesSetlists.test.ts` (`// @vitest-environment happy-dom`)
- Modify: `apps/client/package.json` devDependencies `happy-dom` (pin current major), lockfile

Fixture sources: `/tmp/claude-1000/-home-claude-projects/e93d51f8-3348-4212-80f3-a9e3c98de399/scratchpad/ca-page/page.htm` (extract only the `application/ld+json` script text, pretty-printed) and `/tmp/claude-1000/-home-claude-projects/e93d51f8-3348-4212-80f3-a9e3c98de399/scratchpad/ca-page/concert_setlists-799735.html` (copy as is).

**Interfaces:**
- Produces:
  - `type ProbableSetlist = { act: string; date: string; url: string; songs: string[] }`
  - `type ManualConcertDraft = { title: string; date: string; endDate?: string; venueName: string; city: string; isFestival: boolean; artists: { name: string; headliner: boolean }[]; sourceUrl?: string; probableSetlists: ProbableSetlist[] }` (same shape as server `ManualInput`)
  - `parseConcertArchives(jsonLd: string[]): ManualConcertDraft | null` (`probableSetlists: []`)
  - `parseProbableSetlists(root: ParentNode): ProbableSetlist[]`
  - `encodeDraft(d: ManualConcertDraft): string`, `decodeDraft(s: string): ManualConcertDraft | null` (base64url of UTF-8 JSON via `TextEncoder`/`btoa`; `null` on any error or missing `title`/`date`)
  - `bookmarkletHref(origin: string): string`

Rules (spec §6): act suffix regex `/\s\([A-Z]{2,3}\)$/`; city = `address.split(",")[0].trim()`; festival = `/festival/i.test(title)`; setlist act = `dt strong` text minus `/ setlist:$/`; keep only `dd` with `.text-warning` matching `/closest one \(from (\d{2})\/(\d{2})\/(\d{4})\)/` (MM/DD/YYYY → ISO); setlist act names are also suffix-stripped so they match `artists[].name`.

Bookmarklet body (the only non-obvious algorithm): every function it calls must be inlined through `.toString()` since it runs on concertarchives, not in the bundle:

```ts
const run = `(async()=>{${parseConcertArchives};${parseProbableSetlists};${encodeDraft};${stripSuffix};
const d=parseConcertArchives([...document.querySelectorAll('script[type="application/ld+json"]')].map(s=>s.textContent||""));
if(!d){alert("No concert found on this page");return}
const w=window.open("about:blank","_blank");
const m=/\\/concert_setlists\\/(\\d+)/.exec(document.documentElement.innerHTML);
if(m){try{const r=await fetch("/concert_setlists/"+m[1]+"?data%5Bajax_request%5D=true",{credentials:"same-origin"});
if(r.ok)d.probableSetlists=parseProbableSetlists(new DOMParser().parseFromString(await r.text(),"text/html"))}catch(e){}}
const u=${JSON.stringify(origin)}+"/concerts/new#ca="+encodeDraft(d);if(w)w.location.href=u;else location.href=u})()`;
return "javascript:" + encodeURIComponent(run);
```

Helpers it uses must be plain `function` declarations (no imports, no closures over module scope) so `toString()` is self-contained. Production builds minify names, so reference them only through the interpolated declarations.

- [ ] **Step 1: Write failing tests:**
  - `parseConcertArchives([fixture])` → `{ title: "Asking Alexandria / Dance Gavin Dance / Face (US) / In Fear", date: "2010-04-14", venueName: "Underground", city: "Cologne", isFestival: false, sourceUrl: "https://www.concertarchives.org/concerts/underground-festival-2010" }`, no `endDate`, artists `["Asking Alexandria","Dance Gavin Dance","Face","In Fear"]` with only the first headliner.
  - `parseConcertArchives(["{not json", '{"@type":"Organization"}'])` → `null`.
  - `decodeDraft(encodeDraft(d))` deep-equals `d` with `venueName: "Kölner Dom"` and act `"Mötley Crüe"`; result has no `+`, `/`, `=`; `decodeDraft("%%%")` → `null`.
  - happy-dom: `parseProbableSetlists(new DOMParser().parseFromString(html,"text/html"))` → 2 items: `{act:"Asking Alexandria", date:"2010-04-27", songs.length 7, songs[0] "A Prophecy", songs[1] "When Everyday's the Weekend", url ends "53d17ba9.html"}`, `{act:"Dance Gavin Dance", date:"2010-04-16", songs.length 10}`.
  - `bookmarkletHref("https://tl.example")` starts with `javascript:` and `new Function(decodeURIComponent(href.slice(11)))` does not throw on construction (syntax check).
- [ ] **Step 2: Run** `pnpm --filter @your_spotify/client test -- concertArchives` → FAIL.
- [ ] **Step 3: Install** `pnpm --filter @your_spotify/client add -D happy-dom`; implement `concertArchives.ts`.
- [ ] **Step 4: Run** client tests → PASS.
- [ ] **Step 5: Commit** `feat(concerts): concertarchives parsers and bookmarklet`.

### Task 4: Client — API, types, probable setlist display

**Files:**
- Modify: `apps/client/src/tunelore/types.ts:235-268` (`ParsedSetlistDto.probable?: boolean`; source union adds `"manual"`; `sourceUrl: string` on the event DTO)
- Modify: `apps/client/src/tunelore/api.ts` (`concertsApi.addManual`, `concertsApi.editManual`)
- Modify: `apps/client/src/tunelore/concerts/setlists.ts` (act group carries `probable: boolean`, `date: string`)
- Modify: `apps/client/src/tunelore/concerts/SetlistBlock.tsx` (label + link for probable acts)
- Modify: `apps/client/src/tunelore/concerts/index.module.css` (`.probable` muted label)
- Test: `apps/client/src/tunelore/concerts/setlists.test.ts`

**Interfaces:**
- Consumes: Task 3 `ManualConcertDraft`.
- Produces:
  - `concertsApi.addManual(d: ManualConcertDraft): Promise<{ data: ConcertEntryDto }>` → `POST /tunelore/concerts/manual`
  - `concertsApi.editManual(key: string, d: Omit<ManualConcertDraft, "sourceUrl" | "probableSetlists">): Promise<{ data: ConcertDetailDto["event"] }>` → `PUT ${concertEvent(key)}/manual` (use the event DTO type the detail endpoint already returns).

- [ ] **Step 1: Write failing test** in `setlists.test.ts`: grouping a `probable: true` setlist gives an act with `probable: true` and `date "2010-04-27"`; a normal one gives `probable: false`.
- [ ] **Step 2: Run** client tests → FAIL.
- [ ] **Step 3: Implement.** `SetlistBlock` under the act name for probable acts: `<p className={s.probable}>Probable setlist · from {date} (<a href={url}>setlist.fm</a>)</p>`; date shown as `formatDate` if the file already uses one, else ISO.
- [ ] **Step 4: Run** client tests + typecheck → PASS.
- [ ] **Step 5: Commit** `feat(concerts): show probable setlists`.

### Task 5: Client — manual form, entry points, bookmarklet setting

**Files:**
- Create: `apps/client/src/tunelore/concerts/ManualConcertForm.tsx` (fields, act list, probable list; `initial`, `onSubmit`, `submitLabel` props)
- Create: `apps/client/src/tunelore/concerts/ManualConcertPage.tsx` (route `/concerts/new`: reads `location.hash` `#ca=` via `decodeDraft`, submits `addManual`, navigates to `/concerts/${encodeURIComponent(eventKey)}`)
- Modify: `apps/client/src/App.tsx:193-208` (route `/concerts/new` in `PrivateRoute`, before `/concerts/:key`)
- Modify: `apps/client/src/tunelore/concerts/AddConcertDialog.tsx` ("Enter by hand" link → close + `navigate("/concerts/new")`)
- Modify: `apps/client/src/tunelore/concerts/ConcertDetailPage.tsx` ("Edit details" dialog with `ManualConcertForm` for `source === "manual"`, saves `editManual`, reloads detail; "concertarchives.org" link when `sourceUrl`)
- Modify: `apps/client/src/tunelore/settings/ConcertsSettings.tsx` (row "Concert Archives bookmarklet": link "Tunelore: add concert" (href via ref, see below) + "Drag this link to your bookmarks bar, then click it on a concertarchives.org concert page.")

**Interfaces:**
- Consumes: Task 3 `decodeDraft`, `bookmarkletHref`, `ManualConcertDraft`; Task 4 `addManual`, `editManual`.
- Produces: `ManualConcertForm({ initial?: ManualConcertDraft, onSubmit: (d: ManualConcertDraft) => Promise<void>, submitLabel: string, showProbable: boolean })`.

React 19 (client uses `^19.3.1`) replaces `javascript:` hrefs with an error-throwing URL, so set the href in a `ref` callback: `ref={(el) => el?.setAttribute("href", bookmarkletHref(window.location.origin))}`.

Form rules: Save disabled until title, date, venue and one act are set; server 400 shows `error` text from the response; bad `#ca=` shows "Could not read the concert data" and an empty form; "From concertarchives.org" note when the draft has `sourceUrl`.

- [ ] **Step 1: Implement** the files above (UI; no unit test beyond Tasks 3-4 — logic lives there).
- [ ] **Step 2: Run** client typecheck, tests, build, oxlint + oxfmt from `apps/client` → PASS.
- [ ] **Step 3: Visual QA** with the Playwright harness from [[tunelore-dev-setup]] (production CSP, `/accounts` mocked non-empty): screenshot `/concerts/new#ca=<encodeDraft(Underground draft with probable setlists)>` (fields filled, 2 probable setlists listed), Settings → Concerts (bookmarklet row), a manual concert detail with the probable label. Made-up data is fine except the fixture draft. Confirm `/concerts/new` renders the form, not a "not found" concert.
- [ ] **Step 4: Commit** `feat(concerts): add concerts by hand and from concertarchives`.

### Task 6: PR and records

- [ ] **Step 1:** Push `feat/manual-concerts`; `gh pr create --repo xinput/tunelore` with summary, screenshots, and the manual check: "Drag the bookmarklet from Settings → Concerts, click it on https://www.concertarchives.org/concerts/underground-festival-2010, Save, see 2 probable setlists".
- [ ] **Step 2:** Append a dated entry to the Affine Tunelore hub (`5aQfDvxWc2`): why (Cloudflare challenge, no API), what (manual source, bookmarklet, probable setlists), PR number.
