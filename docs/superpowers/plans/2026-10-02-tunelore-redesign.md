# Tunelore Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the Tunelore client with the full brand package: dark-only tokens, Manrope + Inter, emblem and SVG wordmark, a new desktop sider, and a mobile bottom tab bar. Routes, features and the server stay as they are.

**Architecture:** A design layer in `apps/client/src/tunelore/design/` holds the tokens (CSS and TS), fonts, brand components and nav helpers. Upstream variables in `index.css` point at the tokens. The MUI theme reads `tokens.ts`. Layout, Sider, Header and Login are rewritten. All other upstream files get value swaps only.

**Tech Stack:** React 19, MUI 9, Recharts 3, Rsbuild, TypeScript, Vitest (new in the client), `@fontsource-variable/{manrope,inter}`, `sharp` (one-off icon script).

**Spec:** `docs/superpowers/specs/2026-10-02-tunelore-redesign-design.md`
**Mockups:** (link removed). The boards are the visual reference for every task: Desktop · Home, Mobile · Home, Mobile · More sheet, Desktop · Login, Wordmark, Foundations.

## Global Constraints

- Work on branch `feat/redesign`. Never push to `main` until the final task: a push to main triggers a release.
- Commit with `git -c user.name=xinput -c user.email=xinput@proton.me commit …`. End each message with `Claude-Session: <session link>`.
- Run `export PATH=~/.local/bin:$PATH` before any `pnpm` command.
- Dark only. No light palette, no `useIsDark`, no `.light-vars`.
- Token names and values are exactly as in spec §4. `--tl-text-faint` is `#848C99`, not `#6B7280`.
- Never reformat upstream files. Edit them in place. Run `oxfmt` only on `src/tunelore`, `public/sw.js` and the new `scripts/` file. Run `oxlint` on the whole client.
- Breakpoint: mobile means `(max-width: 900px)`, the existing `useSider().siderIsDrawer` value.
- Touch targets are at least 44 px on mobile.
- No new icon library. Use `@mui/icons-material` Outlined (idle) and filled (active) pairs.
- No server changes.
- Gate for every task: `pnpm --filter @your_spotify/client typecheck`, `pnpm --filter @your_spotify/client test`, and `pnpm --filter @your_spotify/client build` all pass. `oxlint` is clean.

## Review Focus

1. **Guest view (public token).** Releases, Concerts and Affinity carry `restrict: "guest"`. A guest's bottom bar must show only the allowed tabs (Home, Tops, More), with no badge and no Releases request. Test in Task 3.
2. **Login and register routes.** `siderAllowed` is false there. Neither the sider nor the bottom bar may render, and the content gets no bottom padding. Test in Task 3 (`showNav`).
3. **Radar request fails or returns 401.** The badge and the Home concerts card are hidden silently, with no toast and no console error for 401 (`useTuneloreFeed` already skips that log). Tests in Tasks 3 and 9.
4. **Long names.** Long usernames, artist names and venue names truncate with an ellipsis in the profile card, the More sheet, concert rows and list rows. They never wrap the bottom bar or push icons off-screen. Checked in the Task 10 QA at 390 px.
5. **Affinity disabled.** When `selectAffinityEnabled` is false, Affinity appears neither in the sider nor in More. Test in Task 3.

---

## File map

New, in `apps/client/src/tunelore/design/`:

| File | Purpose |
|---|---|
| `tokens.css` | `--tl-*` custom properties (spec §4) |
| `tokens.ts` | The same values as a TS `tokens` object, for MUI and tests |
| `contrast.ts` / `contrast.test.ts` | WCAG ratio helper and token-pair test |
| `fonts.ts` | Fontsource imports, Latin subset |
| `Wordmark.tsx`, `Emblem.tsx` | Brand marks |
| `nav.ts` / `nav.test.ts` | `splitNav`, `badgeLabel`, `countRecentReleases`, `showNav` |
| `useReleaseBadge.ts` | One fetch per app load, returns a badge label |
| `ProfileCard.tsx` | Sider footer with menu |
| `MobileTopBar.tsx`, `BottomNav.tsx`, `MoreSheet.tsx` | Mobile chrome |
| `TopsTabs.tsx` | Songs / Artists / Albums switcher |
| `CoverFallback.tsx` | Replaces `no_data.png` |
| `chartPalette.ts` / `chartPalette.test.ts` | Categorical series colors |
| `upcoming.ts` / `upcoming.test.ts` | `selectUpcoming` for the Home card |
| `UpcomingConcertsCard.tsx` | Home card |
| `*.module.css` | One per component above that needs styles |

Also new: `scripts/brand-icons.mjs` and `apps/client/vitest.config.ts`.

---

### Task 1: Foundations: test runner, tokens, fonts, dark-only theme

**Files:**
- Create: `apps/client/vitest.config.ts`, `src/tunelore/design/{tokens.css,tokens.ts,contrast.ts,contrast.test.ts,fonts.ts}`
- Modify: `apps/client/package.json` (`"test": "vitest run"`, add devDeps `vitest`, deps `@fontsource-variable/manrope`, `@fontsource-variable/inter`), `.github/workflows/ci.yml` (add a "Test client" step before "Build client": `pnpm --filter @your_spotify/client test`), `src/index.tsx`, `src/index.css`, `src/services/theme.ts`, `src/App.tsx`, `src/scenes/Settings/Settings.tsx`, `public/index.html`
- Delete: `src/scenes/Settings/DarkMode/`

**Interfaces:**
- Produces: `tokens` with keys `bg, bgRaised, surface, surfaceHover, border, borderStrong, text, textMuted, textFaint, teal, blue, tealTint, danger, onAccent, gradient, radiusCard (16), radiusControl (10), fontDisplay, fontBody`. Also `contrastRatio(fg: string, bg: string): number` (hex input, WCAG 2.x formula) and `useTheme(): Theme` (dark only).

- [ ] **Step 1: Install and configure Vitest.** Use the `node` environment and include `src/**/*.test.ts`. Run `pnpm --filter @your_spotify/client test`. Expected: "No test files found" exit, or a pass with 0 tests. Either confirms the wiring.
- [ ] **Step 2: Write `contrast.test.ts`.**
  - `contrastRatio("#000000", "#FFFFFF")` is about 21.
  - For each fg in `[text, textMuted, textFaint, teal]` and each bg in `[bg, bgRaised, surface]`: ratio ≥ 4.5.
  - `contrastRatio(onAccent, teal)` ≥ 4.5, and `contrastRatio(onAccent, blue)` ≥ 4.5 (gradient end).
  - `contrastRatio("#6B7280", bg)` < 4.5. This documents why the faint token changed.
- [ ] **Step 3: Run it.** Expected: FAIL, modules not found.
- [ ] **Step 4: Implement `tokens.ts`, `contrast.ts` and `tokens.css`.** Values and CSS names come from spec §4. `tokens.css` also defines the `.tl-num { font-variant-numeric: tabular-nums }` utility class.
- [ ] **Step 5: Run the tests.** Expected: PASS.
- [ ] **Step 6: Wire fonts and tokens.** `fonts.ts` imports the two Fontsource packages, Latin only. `index.tsx` imports `./tunelore/design/fonts` and `./tunelore/design/tokens.css` before `./index.css`.
- [ ] **Step 7: Update `index.css`.** Remap `.dark-vars` per spec §4, delete `.light-vars`, and set `--font: var(--tl-font-body)` and `--radius: var(--tl-radius-control)`.
- [ ] **Step 8: Make the theme dark only.** Rewrite `theme.ts` per spec §6, with values from `tokens`. Delete `useIsDark`. `App.tsx` always sets `body` class `dark-vars`. Remove `<DarkMode />` and its import from `Settings.tsx`, delete the folder, and add `<meta name="color-scheme" content="dark">` to `index.html`.
- [ ] **Step 9: Run the gate.** Run typecheck, test and build, then `rg -n "useIsDark|light-vars|DarkMode" apps/client/src`. Expected: green, and only the redux `darkMode` field left in the search.
- [ ] **Step 10: Commit.** `feat(design): brand tokens, fonts and dark-only theme`

### Task 2: Brand assets and marks

**Files:**
- Create: `scripts/brand-icons.mjs` (root devDep `sharp`), `public/brand/{emblem.png,wordmark.svg,logo-full.png,logo-mono.png,background.png,background.webp,icon-maskable-512.png}`, `src/tunelore/design/{Wordmark.tsx,Emblem.tsx,manifest.test.ts}`
- Modify: `public/{favicon.ico,apple-touch-icon.png,logo192.png,logo512.png,tunelore-splash-login.png,manifest.json,index.html}`
- Delete: `public/tunelore-logo.png` (run `rg tunelore-logo` first; there must be no references)

**Interfaces:**
- Produces: `Wordmark({ height: number; title?: string; className?: string })` and `Emblem({ size: number; className?: string })`.

- [ ] **Step 1: Write `manifest.test.ts`.** It reads `public/manifest.json` with `fs`.
  - One icon has `purpose: "any"` and `sizes: "512x512"`.
  - One icon has `purpose: "maskable"` with `src` containing `brand/icon-maskable-512.png`.
  - Every icon `src`, stripped of its query, exists on disk.
- [ ] **Step 2: Run it.** Expected: FAIL (no maskable entry).
- [ ] **Step 3: Write `scripts/brand-icons.mjs`.** It reads from `assets/tunelore-brand-package/` and writes every file in spec §3:
  - `favicon.ico`: 16/32/48/64 PNGs packed into an ICO container. The script writes the ICO header itself; no extra dependency.
  - Maskable icon: the 1024 app icon scaled to 410 px, centered on a 512 px `#0B0F14` square.
  - `background.webp`: quality 80.
  Run it once with `node scripts/brand-icons.mjs`.
- [ ] **Step 4: Update `manifest.json` and `index.html`.** Separate `any` and `maskable` entries. Add a `?v=2` suffix to the icon URLs in the manifest and the `<link rel="icon">` / `apple-touch-icon` tags. Point `og:image` / `twitter:image` at `brand/logo-full.png`.
- [ ] **Step 5: Implement `Wordmark.tsx`.** Copy the SVG geometry exactly from the canvas board `Wordmark.dc.html` (`viewBox="0 0 616 100"`, rects, polygons and stroked paths as published). Get the gradient id from `useId()`. Set `role="img"` and `aria-label={title ?? "Tunelore"}`. Width is auto from height. Write the same SVG with a fixed gradient id to `public/brand/wordmark.svg`.
- [ ] **Step 6: Implement `Emblem.tsx`.** It renders `<img src="/brand/emblem.png" alt="" width={size} height={Math.round(size * 280 / 270)}>`.
- [ ] **Step 7: Run the gate.** The tests pass and the build passes.
- [ ] **Step 8: Commit.** `feat(brand): package icons, manifest and wordmark/emblem marks`

### Task 3: Nav model and release badge

**Files:**
- Create: `src/tunelore/design/{nav.ts,nav.test.ts,useReleaseBadge.ts}`
- Modify: `src/components/Layout/Sider/types.tsx`, `src/components/Layout/Sider/useLinks.tsx`

**Interfaces:**
- Consumes: `SiderCategory` and `SiderLink` from `Sider/types.tsx`.
- Produces:
  - `SiderLink` gains `mobile: "tab" | "more" | "hidden"` and `section?: "account"`. Artists and Albums are `"hidden"`: mobile reaches them through `TopsTabs` (Task 6). The account items (Share, Settings, Logout) move to a category labelled `"Account"` that the desktop sider renders in `ProfileCard`, not in the list.
  - `splitNav(categories: SiderCategory[], isGuest: boolean): { tabs: SiderLink[]; more: SiderLink[] }`: applies the guest filter (`restrict === "guest"` hidden for guests), keeps the order, and puts account items last in `more`.
  - `badgeLabel(n: number): string | null` → `null` for 0, `"5"`, `"9+"` for 10 and up.
  - `countRecentReleases(releases: Pick<Release,"releaseDate">[], now: Date, days = 7): number`
  - `showNav(pathname: string): boolean` → false for `/login` and `/register`.
  - `useReleaseBadge(isGuest: boolean): string | null`

- [ ] **Step 1: Write `nav.test.ts`.**
  - `splitNav` on the full link set as a non-guest: tabs are `["/", "/top/songs", "/releases", "/concerts"]`. `more` is `["/sessions", "/all", "/collaborative/affinity", "/share", "/settings/account", "/logout"]`.
  - As a guest: tabs are `["/", "/top/songs"]` and `more` has no restricted links.
  - With affinity disabled (category omitted): Affinity is absent from `more`.
  - `badgeLabel(0) === null`, `badgeLabel(5) === "5"`, `badgeLabel(12) === "9+"`.
  - `countRecentReleases` with now `2026-10-02T12:00Z`: dates `2026-10-01`, `2026-09-26`, `2026-09-25`, `2026-10-09` (future) → 2. `releaseDate` (`YYYY-MM-DD`) parses as UTC midnight. A release counts when `now − 7 days < date ≤ now`.
  - `showNav("/login") === false`, `showNav("/register") === false`, `showNav("/") === true`.
  The test builds plain `SiderCategory[]` fixtures with icons as `null`. It does not call the hook.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement `nav.ts`.** Update `types.tsx` and `useLinks.tsx`:
  - Add a `mobile` value to every item.
  - Rename the groups to Listening / Tops / Radar / With people / Account.
  - Change the "Top songs" label to "Songs", "Top artists" to "Artists", and "Top albums" to "Albums". On the mobile tab, Songs shows as "Tops".
  Make `useSider` reuse `showNav`.
- [ ] **Step 4: Implement `useReleaseBadge`.** It returns null for guests without fetching. Otherwise it fetches `tuneloreApi.releases()` once (on mount, `useEffect` with `[]`) and returns `badgeLabel(countRecentReleases(data, new Date()))`. On any error it returns null, logs nothing for 401, and shows no alert.
- [ ] **Step 5: Run the gate.** Tests pass. Typecheck passes; it catches every `SiderLink` missing `mobile`.
- [ ] **Step 6: Commit.** `feat(nav): mobile nav split and release badge model`

### Task 4: Desktop sider

**Files:**
- Create: `src/tunelore/design/{ProfileCard.tsx,ProfileCard.module.css}`
- Modify (rewrite): `src/components/Layout/Sider/{Sider.tsx,index.module.css}`, `SiderCategory/*`, `SiderTitle/*`, `src/components/Layout/index.module.css` (`.sider` width `var(--tl-nav-width)`, `.contentdrawer` padding-left to match)

**Interfaces:**
- Consumes: `Wordmark`, `Emblem` (Task 2), `useLinks`, `useReleaseBadge`, and the `section: "account"` items (Task 3).
- Produces: `ProfileCard({ username: string; accountLinks: SiderLink[]; toCopy: string; onCopy: () => void })`.

- [ ] **Step 1: Rewrite `SiderTitle`.** `Emblem` 34 + `Wordmark` 19 inside a `Link` to `/`.
- [ ] **Step 2: Restyle `SiderCategory`.**
  - Overline label, 40 px rows, an 18 px icon, the active row in teal tint.
  - The Releases row shows the badge pill (gradient, `--tl-on-accent`, 11 px bold) when `useReleaseBadge` returns non-null.
  - Skip the `Account` category.
  - Keep the existing `CopyToClipboard` behavior for `/share`, moved into `ProfileCard`.
- [ ] **Step 3: Build `ProfileCard`.**
  - Avatar initial, username (ellipsis), and the version line plus the update hint moved from `Sider.tsx`.
  - A settings `IconButton` (`aria-label="Account menu"`) opens a MUI `Menu` with the account links. Share keeps its copy-to-clipboard and alert behavior.
- [ ] **Step 4: Rewrite `Sider.tsx` layout.** Title, `SiderSearch` (restyled with tokens: 40 px, surface fill, 10 px radius), nav, a spacer, then `ProfileCard`. Background `--tl-bg-raised`, right hairline. Remove the `isDrawer` prop and its CSS; Task 5 removes the drawer.
- [ ] **Step 5: Run the gate.** Then run `pnpm --filter @your_spotify/client start` and take a Playwright screenshot of `/` at 1440×900. Compare it with the Desktop · Home board's sider: emblem and wordmark top left, grouped nav, teal active row, profile card at the bottom.
- [ ] **Step 6: Commit.** `feat(nav): branded desktop sider with profile card`

### Task 5: Mobile chrome

**Files:**
- Create: `src/tunelore/design/{MobileTopBar.tsx,BottomNav.tsx,MoreSheet.tsx}` + CSS modules
- Modify: `src/components/Layout/{Layout.tsx,index.module.css,LayoutContext.ts}`, `src/components/Header/{Header.tsx,index.module.css}` (remove only the hamburger; the full restyle is Task 6)

**Interfaces:**
- Consumes: `splitNav`, `useReleaseBadge`, `showNav` (Task 3), `Wordmark`, `Emblem`.
- Produces:
  - `BottomNav({ tabs: SiderLink[]; badge: string | null; onMore: () => void; moreOpen: boolean })`
  - `MoreSheet({ open: boolean; onClose: () => void; items: SiderLink[]; username: string })`
  - `MobileTopBar({ action?: ReactNode })`
  - `LayoutContext` drops `openDrawer`. `closeDrawer` stays as a no-op, because `Sider` search callbacks still call it.

- [ ] **Step 1: Build `BottomNav`.**
  - `<nav aria-label="Main">`, fixed bottom, height `calc(var(--tl-tabbar-height) + env(safe-area-inset-bottom))`, bottom padding equal to the inset.
  - Background `rgba(15,20,26,0.94)` with `backdrop-filter: blur(16px)` and a top hairline.
  - Tabs are `NavLink`s: 22 px icon over an 11 px label. Active is teal and uses the filled icon. The Releases tab carries the badge.
  - The last item is the More `<button aria-haspopup="dialog" aria-expanded={moreOpen}>`, teal while open.
  - Labels: Home, Tops, Releases, Concerts, More.
  - "Tops" is active for any `/top/*` path.
- [ ] **Step 2: Build `MoreSheet`.**
  - MUI `Drawer anchor="bottom"`, 24 px top radius, grab handle, a profile row (avatar initial + username, ellipsis), then 52 px rows.
  - A divider sits before the first `section: "account"` item. Share copies the link like in the sider. Every row closes the sheet on click.
  - Match the Mobile · More sheet board.
- [ ] **Step 3: Build `MobileTopBar`.** `Emblem` 30 + `Wordmark` 16 on the left and an action slot on the right. It is not sticky.
- [ ] **Step 4: Update `Layout.tsx`.**
  - Desktop: unchanged.
  - Mobile with `showNav`: render `MobileTopBar` above `children`, then `BottomNav` and `MoreSheet`. Content gets `padding-bottom: calc(var(--tl-tabbar-height) + env(safe-area-inset-bottom) + 16px)`.
  - Remove the `Drawer` import and branch. Remove the `IconButton` / `Menu` hamburger from `Header.tsx`.
  - Add `viewport-fit=cover` to the viewport meta in `index.html` if it is missing.
- [ ] **Step 5: Run the gate.** Take Playwright screenshots at 390×844 of `/` and of `/` with More open, logged in. Compare them with the two mobile boards. Then check `/login` at 390 px: no bar, no top bar.
- [ ] **Step 6: Commit.** `feat(nav): mobile top bar, bottom tab bar and More sheet`

### Task 6: Header, interval segments, Tops tabs

**Files:**
- Create: `src/tunelore/design/{TopsTabs.tsx,TopsTabs.module.css}`
- Modify: `src/components/Header/{Header.tsx,index.module.css}`, `src/components/IntervalSelector/{IntervalSelector.tsx,index.module.css}`, `src/scenes/Tops/{Songs,Artists,Albums}/*.tsx` (one line each: render `<TopsTabs />` under `Header`)

**Interfaces:**
- Consumes: `allIntervals` and `getAllIndexFromIntervalDetail` from `services/intervals.ts`.
- Produces: `TopsTabs()`, which reads the location and renders nothing on desktop.

- [ ] **Step 1: Restyle `Header`.** It keeps its props.
  - Overline: the current interval name, teal, from `selectIntervalDetail`. Below it, the H1 title (Manrope 800, 34/28 px). `subtitle` as muted meta.
  - Right side: `right`, then the interval control.
  - Mobile: the control goes full width under the title. `subtitle` stays hidden, as today.
- [ ] **Step 2: Swap the controls in `IntervalSelector`.** Replace both the `RadioGroup` and the `Select` branch with one `ToggleButtonGroup exclusive`. The segments come from `allIntervals`. Mobile labels use the map `{ "This week": "Week", "This month": "Month", "This year": "Year" }`; other names pass through. A gear `ToggleButton` (`aria-label="Custom range"`, `value={-1}`) opens the existing dialog and is selected when the custom range is active. Keep the dialog and `onChange` logic as they are.
- [ ] **Step 3: Style the segments.** Add a `MuiToggleButtonGroup` / `MuiToggleButton` override in `theme.ts`: surface track, 4 px padding, 32 px segments with 8 px radius; the selected segment uses `--tl-bg` with a 1 px `rgba(0,229,171,0.35)` ring; 44 px tall on mobile.
- [ ] **Step 4: Build `TopsTabs`.** It renders on mobile only: `role="tablist"` with Songs / Artists / Albums `NavLink`s to `/top/songs`, `/top/artists` and `/top/albums`, and a 2 px teal underline on the active one.
- [ ] **Step 5: Run the gate.** Take screenshots of `/top/artists` at both viewports.
- [ ] **Step 6: Commit.** `feat(design): page header, segmented interval control, Tops tabs`

### Task 7: Restyle sweep: cards, charts, lists

**Files:**
- Create: `src/tunelore/design/{chartPalette.ts,chartPalette.test.ts,CoverFallback.tsx}`
- Modify: `src/services/colors.ts` (`getColor` returns `chartPalette[i]` first, then falls back to the existing list), CSS modules under `src/components/{Card,TitleCard,ChartCard,BackgroundCard,ImplementedCards,ImplementedCharts,charts,InlineTrack,InlineArtist,InlineAlbum,History,IdealImage,Text}` and `src/scenes/{Home,Tops,AllStats,ArtistStats,AlbumStats,TrackStats,LongestSessions,Benchmarks,Collaborative}`, plus `IdealImage.tsx` (use `CoverFallback` when there are no images)

**Interfaces:**
- Produces: `chartPalette: readonly string[]` (8 entries, `[0] = "#00E5AB"`, `[1] = "#3B82F6"`), `chartMuted = "#2C3A47"`, and `CoverFallback({ size?: number | string; round?: boolean })`.

- [ ] **Step 1: Load the `dataviz` skill.** Derive the 6 colors after teal and blue with its validator.
- [ ] **Step 2: Write `chartPalette.test.ts`.**
  - Length 8, `[0]` and `[1]` as above, all unique.
  - `contrastRatio(c, tokens.surface) ≥ 3` for every entry (non-text graphics).
  - The relative-luminance spread between neighbors: `|L(i) − L(i+1)| ≥ 0.05` for i < 7.
- [ ] **Step 3: Run it.** Expected: FAIL.
- [ ] **Step 4: Implement `chartPalette.ts`** with the validated values. Wire it into `getColor`.
- [ ] **Step 5: Run it.** Expected: PASS.
- [ ] **Step 6: Restyle cards.** Surface fill, 16 px radius, `--tl-border` hairline, no shadow, H2 titles in Manrope 700 18 px. Stat numbers in Manrope 800 with `.tl-num`.
- [ ] **Step 7: Restyle charts.**
  - Single-series bars and lines use teal. Where a chart marks the current period, use the gradient via an SVG `<linearGradient>` in that chart; earlier periods use `chartMuted`.
  - Axes and ticks use `--tl-text-faint` at 12 px. The grid is dashed `--tl-border`.
  - Recharts tooltips use surface-hover, a 10 px radius and 13 px text.
- [ ] **Step 8: Restyle lists.** 60 px rows, 8 px cover radius, circular artist images, the rank in faint Manrope with tabular numbers. A gradient progress bar where Tops shows a ratio.
- [ ] **Step 9: Swap hardcoded colors.** Replace every remaining hardcoded color in the touched CSS modules with a token (`rg -n "#[0-9a-fA-F]{3,6}|rgba?\(" apps/client/src --glob '*.css' --glob '!src/tunelore/**'`). Afterwards, only `rgba` hairline values may remain, and only where no token fits. List them in the commit body.
- [ ] **Step 10: Run the gate.** Take screenshots of `/`, `/all`, `/top/songs`, and one artist page at 1440 and 390. Compare `/` with the Desktop · Home board.
- [ ] **Step 11: Commit.** `feat(design): cards, charts, lists and chart palette`

### Task 8: Restyle sweep: dialogs, radar, settings, login

**Files:**
- Modify:
  - `src/components/{Dialog,PlaylistDialog,BlacklistArtistDialog,SimpleDialogContent}`
  - `src/tunelore/**` CSS modules, `src/tunelore/common/{RadarEmpty.tsx,CoverPlay.tsx,ReasonBadge.tsx}`, `src/tunelore/concerts/EventDetailSheet.tsx` (fallback image → `CoverFallback`)
  - `src/scenes/Settings/**` CSS
  - `src/scenes/Account/Login/{Login.tsx,*.module.css}` (rewrite)
- Delete: `public/no_data.png`, `public/no_data_faded.png` (after `rg no_data` shows no references)

**Interfaces:**
- Consumes: `CoverFallback` (Task 7), `Emblem`, `tokens`.

- [ ] **Step 1: Restyle dialogs and sheets.** Add `MuiDialog` (20 px radius) and `MuiDrawer` bottom (24 px top radius) overrides in `theme.ts`. Put a grab handle on `EventDetailSheet`.
- [ ] **Step 2: Restyle the radar pages.**
  - Use the tokens and chip variants. `ReasonBadge` uses the teal tint. The release type uses the neutral outline, and festivals use the blue tint (`#8DB6FA` text on `rgba(59,130,246,0.16)`).
  - `RadarEmpty` shows `<Emblem size={64}>` at 40 % opacity instead of `no_data_faded.png`.
  - `CoverPlay` and `EventDetailSheet` use `CoverFallback` instead of `/no_data.png`.
- [ ] **Step 3: Restyle Settings.** Section cards with overline labels. Inputs and selects follow the `MuiOutlinedInput` override: `--tl-bg` fill, strong border, teal focus, 44 px.
- [ ] **Step 4: Rewrite the Login page.** Follow the Desktop · Login board:
  - A full-bleed `background.webp` with a `background.png` fallback via `image-set`.
  - A centered card, max 460 px, 24 px radius, `rgba(26,31,38,0.92)`.
  - The splash strip, 132 px tall, `object-fit: cover`.
  - An H1 "Welcome back" and the body line "Your listening history, new releases from artists you follow, and concerts near you."
  - The existing login action as a contained primary button "Log in with Spotify", 52 px.
  - The tagline `YOUR MUSIC. YOUR ARTISTS. ALWAYS IN TUNE.` in overline style.
  Keep every existing login behavior: the link target and any error or registration messages.
- [ ] **Step 5: Run the gate.** Take screenshots of `/releases`, `/concerts`, `/settings/account`, `/login`, and one open concert sheet at both viewports.
- [ ] **Step 6: Commit.** `feat(design): dialogs, radar pages, settings and branded login`

### Task 9: Upcoming concerts on Home

**Files:**
- Create: `src/tunelore/design/{upcoming.ts,upcoming.test.ts,UpcomingConcertsCard.tsx,UpcomingConcertsCard.module.css}`
- Modify: `src/scenes/Home/Home.tsx` (add one `Grid` item after `BestArtist`: `size={{ xs: 12, md: 6, lg: 4 }}`)

**Interfaces:**
- Consumes: `tuneloreApi.events`, `EventFeedItem` (`datetime`, `artistName`, `venueName`, `venueCity`, `isFestival`, `festivalName`), `useTuneloreFeed`.
- Produces: `selectUpcoming(events: EventFeedItem[], now: Date, limit = 3): EventFeedItem[]`.

- [ ] **Step 1: Write `upcoming.test.ts`.**
  - Events dated before `now` are dropped.
  - The result is sorted ascending by `datetime`.
  - At most 3 are returned.
  - An empty input gives an empty output.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement `selectUpcoming`.**
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Build `UpcomingConcertsCard`.**
  - It returns `null` for guests, on error, while loading, and when `selectUpcoming` is empty.
  - Each row has a date tile: month in teal 10 px caps, day in Manrope 800 20 px. Next to it, the artist (the festival name when `isFestival`) and "venue · city", both with ellipsis.
  - The title row is "Upcoming concerts" with a "See all" `Link` to `/concerts`.
  - Match the Desktop · Home board.
- [ ] **Step 6: Run the gate.** Take a screenshot of `/` at 1440 and 390.
- [ ] **Step 7: Commit.** `feat(home): upcoming concerts card`

### Task 10: QA pass and merge

**Files:**
- Modify: whatever the QA finds, scoped to the earlier tasks' files.

- [ ] **Step 1: Run the full gate plus lint.** Run `cd apps/client && pnpm exec oxlint -c ../dev/.oxlintrc.json . && pnpm exec oxfmt -c ../dev/.oxfmtrc.json --check src/tunelore public/sw.js`. Expected: clean.
- [ ] **Step 2: Take Playwright screenshots.** Pages: Home, Tops songs, an artist page, All stats, Releases, Concerts, Settings, Login, and the More sheet. Viewports: 1440×900 and 390×844. Send them to the user with `SendUserFile`, next to the canvas link.
- [ ] **Step 3: Check the Review Focus.**
  - A guest session via `?token=` public link: bottom bar shows Home / Tops / More, no badge, no `/tunelore/releases` request in the network log.
  - Long-name overflow at 390 px.
  - Affinity disabled.
  - `/login` without chrome.
- [ ] **Step 4: Check keyboard and screen-reader basics.** Tab order through the sider and the bottom bar, a visible focus ring (teal 2 px outline on every interactive element), and `aria-current="page"` on the active link (`NavLink` sets it).
- [ ] **Step 5: Merge after user approval of the screenshots.** Run `git switch main && git merge --no-ff feat/redesign && git push`. Then watch CI → Release → Docker. Then `git pull` to pick up the version bump commit.
- [ ] **Step 6: Give the user the on-device checklist.** On iOS, remove and re-add the PWA so the new icon shows. Then check the bottom bar safe area, the More sheet swipe-to-close, and the login background.
