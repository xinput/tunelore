# Tunelore UI Consistency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Radar UI (Releases, Concerts, artist Radar card, Radar settings) look and behave like the upstream your_spotify UI, with brand teal as the only accent colour.

**Architecture:** Two steps. First, one accent token system is applied app-wide (option A from the audit). Second, the Radar screens are rebuilt from upstream building blocks: `Header`, page padding, `TitleCard`, `Text`, the `InlineArtist` look and the `PlayButton` look. These are wrapped in a few small shared Tunelore components in `apps/client/src/tunelore/common/`. Server code and API contracts do not change.

**Tech Stack:** React 19, MUI 9, CSS modules, rsbuild.

**Spec:** `docs/superpowers/specs/2026-10-01-tunelore-merge-design.md` (§2 upstream boundary, §5 UI). **Audit (the requirements for this plan):** `.planning/design/ux-audit.md`.

## Global Constraints

- Client unit tests are out of scope (spec §1). Each task is verified by `pnpm --filter @your_spotify/client typecheck`, `pnpm --filter @your_spotify/client build`, `npx oxlint -c ../dev/.oxlintrc.json <touched files>` and `npx oxfmt -c ../dev/.oxfmtrc.json --check src/tunelore public/sw.js` (run from `apps/client`).
- Never reformat upstream files. Edits to upstream files are one-line, value-level hook-ins. Lines keep their original line endings.
- Brand palette (`assets/tunelore-brand-package/brand/palette.json`): accent `#00E5AB` (dark) / `#00875F` (light, ≥ 4.5:1 on white), secondary `#3B82F6` ("links, secondary actions, data visualization").
- No layout redesign of upstream pages. Only the Tunelore screens change structure.
- Copy strings verbatim from the steps.
- Commit: `git -c user.name=xinput -c user.email=xinput@proton.me commit …`.

## Colour roles (decision A)

| Token | Dark | Light | Used for |
|---|---|---|---|
| `--primary` (unchanged) | near-white | black | strong text, neutral UI |
| `--accent` | `#00E5AB` | `#00875F` | active/selected state, play icon, focus/hover highlight, MUI `primary` |
| `--accent-secondary` (new) | `#3B82F6` | `#2563EB` | charts, secondary actions |

## Review Focus

1. **Light mode:** every accent usage stays readable on white (`--accent` light = `#00875F`). Check the checkbox, range picker, play icon and chips in light mode.
2. **Charts:** the upstream charts switch from `--primary` to `--accent-secondary`. Bars and lines must stay visible on both backgrounds, and recharts must accept the CSS variable in `fill`/`stroke` (it already does with `--primary`).
3. **Long names:** a festival with 10 artists, or a 120-character release title, must not break the 48px row. Text truncates with an ellipsis and the full value is in `title`.
4. **Keyboard:** after rows stop being clickable as a whole, every action (play, open, details, tickets, calendar) must be reachable with Tab and have an `aria-label`.
5. **Guest share link:** the artist page Radar card still renders nothing for guests, and no new request is added to Radar pages.

---

### Task 1: Accent tokens app-wide

**Files:**
- Modify: `apps/client/src/index.css` (`.dark-vars`/`.light-vars`: `--accent`, `--accent-secondary`; remove the global `--accent`)
- Modify (one value each, upstream): `components/PlayButton/index.module.css:22`, `components/IntervalSelector/RangePicker/index.module.css:53,64`, `components/Tooltip/index.module.css:4` → `var(--accent)`; `components/charts/Bar/Bar.tsx:36`, `components/charts/Line/Line.tsx:31-32` → `var(--accent-secondary)`; `services/theme.ts:47` checkbox override → `var(--accent)`
- Modify: `services/theme.ts` palette: `primary.main` = `#00E5AB` dark / `#00875F` light (keep), `secondary.main` = `#3B82F6` / `#2563EB`
- Modify: `apps/client/src/tunelore/**/index.module.css`: every `var(--primary)` used as a highlight → `var(--accent)`

- [ ] **Step 1:** Apply the edits above.
- [ ] **Step 2: Verify.** Run `grep -rn "var(--primary)" apps/client/src --include=*.css --include=*.tsx --include=*.ts`. The only remaining hits must be text/neutral uses, so list each remaining hit with its reason in the report. Then run typecheck, build and lint (see Global Constraints).
- [ ] **Step 3: Commit:** `style(client): single brand accent token across the app`

---

### Task 2: Shared Radar building blocks

**Files (all new in `apps/client/src/tunelore/common/`):**
- `RadarPage.tsx` + `RadarPage.module.css`
- `RadarRow.tsx` + `RadarRow.module.css`
- `CoverPlay.tsx`
- `ArtistLink.tsx`
- `RadarEmpty.tsx` (replaces `EmptyFeed.tsx`; delete it in Task 3 once unused)
- Modify: `apps/client/src/services/date.ts`: add `DateFormatter.toWeekdayDayMonthTime(date: Date): string` (`Intl.DateTimeFormat(currentUsedDateFormat, { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })`). This is a small additive upstream hook-in.

**Interfaces (Tasks 3–5 use these exact names):**
- `RadarPage({ title, subtitle, cardTitle, right, children }: { title: string; subtitle: string; cardTitle: string; right?: ReactNode; children: ReactNode })`:
  - upstream `Header` (with `hideInterval`);
  - `.content` with upstream's rule (`@media (min-width: 960px) { padding: var(--page-padding) }`);
  - `TitleCard noBorder title={cardTitle} right={right}` around `children`.
- `RadarRow({ media, title, titleAttr, lines, actions }: { media: ReactNode; title: ReactNode; titleAttr: string; lines: ReactNode[]; actions?: ReactNode })`:
  - flat row with min-height 56px and 48px media;
  - title is `Text element="strong" size="normal"` with ellipsis;
  - each line is `Text size="normal"` in `--text-grey`;
  - actions are right-aligned;
  - rows are separated by `border-bottom: 1px solid var(--divider)` (none on the last row);
  - no background fill, no row hover, and the row is never clickable as a whole.
- `CoverPlay({ src, alt, onPlay }: { src: string | null; alt: string; onPlay?: () => void })`:
  - 48px image, using upstream `components/PlayButton/index.module.css` classes via `import s from "../../components/PlayButton/index.module.css"`;
  - the `PlayArrow` `IconButton` with `aria-label="Play"` is shown only when `onPlay` is set;
  - fallback image `/no_data.png`, also on `onError`.
- `ArtistLink({ id, name }: { id: string | null; name: string })`:
  - with an `id`: `Link` to `/artist/${id}` styled with the upstream `components/InlineArtist/index.module.css` `.root` class;
  - without an `id`: plain `Text`.
- `RadarEmpty({ text, action }: { text: string; action?: ReactNode })`: centred `img src="/no_data_faded.png" alt=""` (max-width 160px), `Text size="normal"`, then `action`.

- [ ] **Step 1:** Implement the components and the `DateFormatter` method.
- [ ] **Step 2: Verify** typecheck, build and lint.
- [ ] **Step 3: Commit:** `feat(client): shared Radar layout components built on upstream UI`

---

### Task 3: Releases page on the shared blocks

**Files:** Modify `tunelore/releases/ReleasesPage.tsx`, `tunelore/releases/ReleaseCard.tsx` (rename it to `ReleaseRow.tsx` and update its imports, including `artist/ArtistRadar.tsx`) and `tunelore/releases/index.module.css` (keep only toolbar rules). Modify `tunelore/common/ReasonBadge.tsx` and `tunelore/common/SortSelect.tsx`. Delete `tunelore/common/EmptyFeed.tsx` after its last use is gone.

**Page and controls:**
- **Page:** `RadarPage title="Releases" subtitle="New releases from artists you follow or play" cardTitle="Latest releases" right={<toolbar/>}`.
- **Toolbar:** `SortSelect` gets a `label` prop (MUI `FormControl` + `InputLabel`), used as `label="Sort by"`. The type and source filters are `Chip size="small"`: `variant="outlined"` for all chips, `color="primary"` only when active.

**Release row:**
- **Media:** `CoverPlay` (cover + play).
- **Title:** release title.
- **Lines:**
  - first line: `ArtistLink` · type label · formatted date;
  - second line: `ReasonBadge`.
- **Actions:** an `IconButton` with an `OpenInNew` icon, `aria-label="Open in Spotify"`, `href=spotifyUrl`, `target="_blank"`, plus a `Tooltip` "Open in Spotify".

**ReasonBadge:**
- Both chips use `size="small" variant="outlined"`, with no colour fill.
- Labels: `Followed` and `${plays} plays`.

**States:**
- Loading: upstream `Loader`.
- Error: `RadarEmpty text="Could not load releases."`.
- No releases at all: `RadarEmpty text="Nothing yet. Tunelore checks for new releases every day."`.
- Filters hide everything: `RadarEmpty text="No release matches these filters."`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Verify** typecheck, build and lint. `grep -rn "EmptyFeed" apps/client/src` returns nothing.
- [ ] **Step 3: Commit:** `style(client): releases page uses upstream list layout`

---

### Task 4: Concerts page on the shared blocks

**Files:** Modify `tunelore/concerts/ConcertsPage.tsx`, `EventCard.tsx` (rename it to `EventRow.tsx` and update its imports, including `artist/ArtistRadar.tsx`), `EventArtists.tsx`, `EventDetailSheet.tsx` and `index.module.css` (keep only toolbar and sheet rules).

**Page:** `RadarPage title="Concerts" subtitle="Upcoming concerts near you" cardTitle="Upcoming concerts" right={<SortSelect label="Sort by" …/>}`.

**Event row:**
- **Media:** `CoverPlay src=thumbUrl alt=title` (no `onPlay`).
- **Title:** `getEventTitle(event)`. When `isFestival`, prefix it with `Chip size="small" variant="outlined" label="Festival"`.
- **Lines:**
  - first line: date · city · venue · `${km} km`;
  - second line: artists via `ArtistLink`, comma-separated.
- **Actions, in this order:**
  1. a Tickets/Info `Button size="small"`: `variant="outlined"` for both, with label `Tickets` when `ticketUrl` exists, else `Info`;
  2. a calendar `IconButton` (`aria-label="Add to calendar"`);
  3. a details `IconButton` with an `InfoOutlined` icon and `aria-label="Details"` that opens `EventDetailSheet`.
- The row itself is no longer clickable: remove `role="button"`, `onClick`, `onKeyDown`, the hover border and the festival left border.

**Dates (`formatEventDateTime`):**
- A string with `Z` or `±hh:mm` → `DateFormatter.toWeekdayDayMonthTime(new Date(s))`.
- A plain local `YYYY-MM-DDTHH:mm:ss` → build a local `Date` from its parts, then `DateFormatter.toWeekdayDayMonthTime`. The venue wall-clock time is kept.
- Remove the hard-coded `"en-GB"`.

**Empty and error states:**
- Error: `RadarEmpty text="Could not load concerts."`.
- Empty: `RadarEmpty text="No concerts near you yet. Check your location and radius in Settings → Radar." action={<Button component={Link} to="/settings/radar">Open Radar settings</Button>}`.

**Detail sheet:**
- Artist names use `ArtistLink`.
- The title and dates use the same helpers as the row.

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Verify** typecheck, build and lint. `grep -rn '"en-GB"' apps/client/src/tunelore` returns nothing.
- [ ] **Step 3: Commit:** `style(client): concerts page uses upstream list layout and user date format`

---

### Task 5: Artist Radar card and Radar settings polish

**Files:** Modify `tunelore/artist/ArtistRadar.tsx` and `tunelore/settings/RadarSettings.tsx`.

**ArtistRadar:**
- Keep the `TitleCard` titled "Radar" and its behaviour (`null` while loading, on error, or when empty).
- Sections "Latest releases" and "Upcoming concerts" render `ReleaseRow`/`EventRow` directly, so the rows provide the dividers.
- Section headings use `Text element="strong" size="normal"`, with 8px top margin before the second section.

**RadarSettings:**
- Move the push support text, the iOS hint and the fallback-provider help into the `left` of their `SettingLine`. Each sits under the label as a `Text size="small"` in `--text-grey`, inside a `div` with `display: flex; flex-direction: column`.
- No loose `Text` lines remain between `SettingLine`s.
- The sync line becomes `left="Check for new releases and concerts" right={<Button onClick=…>Sync now</Button>}`.
- Contained buttons keep MUI `primary` (now `--accent`). No other colour changes.

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Verify** typecheck, build and lint.
- [ ] **Step 3: Commit:** `style(client): artist radar and radar settings follow upstream patterns`

## Self-review notes

Each audit finding maps to a task:

| Audit finding | Task |
|---|---|
| #1 two primary colours | 1 |
| #13 light-mode accent | 1 |
| #2 link styling | 2 (`ArtistLink`), used in 3 and 4 |
| #3 dates | 2 (`DateFormatter` method), used in 4 |
| #4 page padding | 2 (`RadarPage`), used in 3 and 4 |
| #5 missing `TitleCard` | 2 (`RadarPage`), used in 3 and 4 |
| #6 card vs row | 2 (`RadarRow`, `CoverPlay`), used in 3 and 4 |
| #7 typography | 2 (`RadarRow`), used in 3 and 4 |
| #8 click targets | 4 |
| #9 heavy teal | 3 |
| #10 empty states | 2 (`RadarEmpty`), used in 3 and 4 |
| #11 unlabelled sort | 3 |
| #12 settings help text | 5 |

There are no server changes and no API changes.
