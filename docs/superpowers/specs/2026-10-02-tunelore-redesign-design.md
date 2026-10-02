# Tunelore Redesign — Design Spec

Date: 2026-10-02
Status: draft, awaiting review
Mockups (approved direction): (link removed)

## 1. Goal

Make Tunelore look and feel like one modern product instead of a reskinned
your_spotify fork, and apply the full brand package in
`assets/tunelore-brand-package/` (palette, emblem, wordmark, icons, splash,
background, tagline).

Success means:

- Every screen uses the brand tokens, the new type pair and the new component
  styles. No upstream grey/blue leftovers are visible.
- The emblem and wordmark appear in the sider, the mobile header and the login
  screen. Favicon, PWA icons and the Apple touch icon come from the package.
- On a phone (iOS PWA) navigation is a bottom tab bar, not a hamburger drawer.
- Routes, features and data behave exactly as before, except for the two small
  additions in §9.
- Upstream merges stay cheap: upstream files get value swaps or small edits, not
  rewrites, except for the files listed in §8.

## 2. Decisions taken during brainstorming

| Topic | Decision |
|---|---|
| Scope | Reskin + structure: tokens, type, components, brand assets, navigation and page layout. Routes and features unchanged. |
| Theme | Dark only. The light/follow setting is removed from the client. |
| Typefaces | Manrope (headings, stats) + Inter (body, tables), bundled via `@fontsource-variable`, no Google Fonts request. |
| Logos | SVG redraw of the wordmark (approved from the mockup). Emblem stays PNG. |
| Mobile nav | Bottom tab bar: Home, Tops, Releases, Concerts, More. More opens a sheet. |
| Build approach | A: design layer in `src/tunelore/design/`, value swaps in upstream CSS, real rewrites only for layout/nav/header. |

## 3. Brand assets

All package files are copied (not moved) into the client. The package folder
stays as the source of truth.

| Package file | Destination | Used by |
|---|---|---|
| `logos/tunelore-emblem-transparent.png` (270×280) | `public/brand/emblem.png` | Sider, mobile header, More sheet. Display size is max 64 px; the source is too small for larger use. |
| Wordmark (SVG redraw) | `src/tunelore/design/Wordmark.tsx` + `public/brand/wordmark.svg` | Sider, mobile header. The static SVG is for non-React use. |
| `logos/tunelore-logo-full-color-transparent.png` | `public/brand/logo-full.png` | `og:image` / `twitter:image` in `index.html`. |
| `logos/tunelore-monochrome-transparent.png` | `public/brand/logo-mono.png` | Not used in the UI now. Shipped for completeness. |
| `icons/tunelore-favicon-{16,32,48,64}.png` | `public/favicon.ico` (multi-size, generated) | Browser tab. |
| `icons/tunelore-favicon-180.png` | `public/apple-touch-icon.png` | iOS home screen. |
| `icons/tunelore-favicon-{192,512}.png` | `public/logo192.png`, `public/logo512.png` | Manifest, `purpose: "any"`. |
| `icons/tunelore-app-icon-1024.png` | `public/brand/icon-maskable-512.png` (generated) | Manifest, `purpose: "maskable"`. Composite the icon on a full-bleed `#0B0F14` square with the mark inside the 80 % safe zone. |
| `backgrounds/tunelore-background-1920x1080.png` | `public/brand/background.png` (+ WebP) | Login page background. |
| `backgrounds/tunelore-splash-login-1920x390.png` | `public/tunelore-splash-login.png` (replace in place) | Header strip of the login card. |
| Tagline `YOUR MUSIC. YOUR ARTISTS. ALWAYS IN TUNE.` | `Login.tsx` | Login card footer. |

The current upstream `favicon.ico`, `logo192.png`, `logo512.png`,
`apple-touch-icon.png` and `tunelore-logo.png` are replaced or deleted.
`manifest.json` gets separate `any` and `maskable` entries.

Icon generation is a one-off script, `scripts/brand-icons.mjs`. It uses `sharp`,
installed as a root devDependency, and its output is committed. CI does not
run it.

### Wordmark component

`<Wordmark height={number} />` renders the approved SVG from the canvas
(`viewBox="0 0 616 100"`, letters `#E5E7EB`, the three-bar E filled with the
teal→blue gradient). It takes a `title` prop for `aria-label`, default
`"Tunelore"`. Each instance gets a unique gradient id from `useId()`.

`<Emblem size={number} />` renders `public/brand/emblem.png` with `alt=""`.
The emblem is always next to the wordmark, which carries the accessible name.

## 4. Design tokens

New file `src/tunelore/design/tokens.css`, imported once in `index.tsx` before
`index.css`. Every name is prefixed with `--tl-`.

| Token | Value | Use |
|---|---|---|
| `--tl-bg` | `#0B0F14` | Page background |
| `--tl-bg-raised` | `#0F141A` | Sider, bottom bar, sheets' backdrop surface |
| `--tl-surface` | `#1A1F26` | Cards, inputs, menus, dialogs |
| `--tl-surface-hover` | `#232A33` | Hover and selected rows |
| `--tl-border` | `rgba(229,231,235,0.08)` | Hairlines, card outlines |
| `--tl-border-strong` | `rgba(229,231,235,0.16)` | Input and secondary-button outlines |
| `--tl-text` | `#E5E7EB` | Primary text |
| `--tl-text-muted` | `#9CA3AF` | Secondary text |
| `--tl-text-faint` | `#848C99` | Overlines, axis labels, timestamps |
| `--tl-teal` | `#00E5AB` | Active state, key highlights, deltas |
| `--tl-blue` | `#3B82F6` | Links in prose, data accent |
| `--tl-teal-tint` | `rgba(0,229,171,0.10)` | Active nav item, chips |
| `--tl-gradient` | `linear-gradient(135deg, #00E5AB, #3B82F6)` | Primary button, badges, current-period bars |
| `--tl-danger` | `#F26D6D` | Destructive actions, errors |
| `--tl-on-accent` | `#0B0F14` | Text on teal or gradient |
| `--tl-radius-card` | `16px` | Cards, sheets (top corners 24 px) |
| `--tl-radius-control` | `10px` | Buttons, inputs, nav items |
| `--tl-radius-pill` | `999px` | Chips, badges |
| `--tl-font-display` | `"Manrope Variable", sans-serif` | Headings, stat numbers |
| `--tl-font-body` | `"Inter Variable", sans-serif` | All other text |
| `--tl-nav-width` | `256px` | Desktop sider |
| `--tl-tabbar-height` | `60px` | Mobile tab bar, before the safe-area inset |

Note: the mockups use `#6B7280` for faint text. It fails WCAG AA on both
backgrounds (about 4.1:1), so `--tl-text-faint` is `#848C99` instead. That
value passes 4.5:1 on `--tl-bg` and `--tl-surface`.

### Upstream variable remap

The `.dark-vars` block in `src/index.css` keeps its variable names. Its values
point to the tokens instead, for example `--background: var(--tl-bg)`,
`--hover: var(--tl-surface-hover)`, `--divider: var(--tl-border)` and
`--font: var(--tl-font-body)`. `--radius` becomes `var(--tl-radius-control)`.
`--hardshadow` and `--shadow` become `none`: elevation comes from surface steps,
not shadows. The `.light-vars` block is deleted.

About 25 hardcoded colors remain in upstream CSS modules. Each one is swapped
for the matching token in place (value swap only, no reformat).

## 5. Typography

- Add `@fontsource-variable/manrope` and `@fontsource-variable/inter` to the
  client. Import only the Latin subset in `index.tsx`.
- Scale:
  - Stat: Manrope 800, 32–40 px, `-0.02em`, tabular numbers.
  - H1: Manrope 800, 28 px mobile / 34 px desktop.
  - H2 (card title): Manrope 700, 18 px.
  - Body: Inter 400, 15 px, line-height 1.55.
  - Meta: Inter 400, 13 px, muted.
  - Overline: Inter 600, 11 px, uppercase, `+0.14em`.
- `font-variant-numeric: tabular-nums` applies to every number in stats,
  charts, ranks, durations and play counts. Utility class: `.tl-num`.

## 6. MUI theme

`src/services/theme.ts` becomes dark-only and reads the token values from one
TS module, `src/tunelore/design/tokens.ts`. That module mirrors `tokens.css`,
because MUI needs real values, not CSS variables, for its color math.
`useIsDark` is deleted and callers are updated.

- `palette`: mode `dark`; primary `--tl-teal`; secondary `--tl-blue`;
  error `--tl-danger`; background default `--tl-bg`, paper `--tl-surface`;
  text primary/secondary from the tokens; divider `--tl-border`.
- `typography`: body font Inter; `h1`–`h6` in Manrope with the scale above;
  `button` uses `textTransform: none` and weight 600.
- `shape.borderRadius`: 10.
- Component overrides:
  - `MuiButton`: contained primary uses the gradient background and
    `--tl-on-accent` text. Outlined uses `--tl-border-strong`. Text buttons are
    teal. Height 40 px, 44 px on touch.
  - `MuiPaper`: `--tl-surface`, no background image, 1 px `--tl-border`
    outline. Elevation shadows are off.
  - `MuiCard`: radius 16 px.
  - `MuiDialog`: radius 20 px. Full-screen on phones, where it already is.
  - `MuiDrawer` (bottom anchor): top radius 24 px, grab handle.
  - `MuiOutlinedInput` / `MuiSelect`: `--tl-bg` fill, `--tl-border-strong`
    outline, teal focus ring, 44 px height.
  - `MuiTabs`: teal 2 px indicator, label color muted → text.
  - `MuiChip`: pill shape, tint variants (teal tint / blue tint / neutral
    outline).
  - `MuiTooltip`: `--tl-surface-hover` background, 13 px text.
  - `MuiSwitch` / `MuiCheckbox`: teal when checked.
  - `MuiSkeleton`: `--tl-surface-hover`, radius 10 px.
  - `MuiToggleButtonGroup`: segmented control (§8.4).

## 7. Dark-only cleanup

- `App.tsx` always applies `dark-vars`. The `light-vars` branch is removed.
- `scenes/Settings/Settings.tsx` drops the `<DarkMode />` section, and
  `scenes/Settings/DarkMode/` is deleted.
- The redux `darkMode` field and the server user field stay untouched. The
  client ignores them. This keeps the server and upstream schema unchanged.
- `index.html` keeps `theme-color` `#0B0F14` and gets
  `<meta name="color-scheme" content="dark">`.

## 8. Layout and navigation

### 8.1 Navigation model

`components/Layout/Sider/useLinks.tsx` stays the single source of nav items.
Each item gains `mobile: "tab" | "more"` and an optional `badge`. Tab items:
Home, Tops (opens `/top/songs`; Tops pages get a song/artist/album tab strip),
Releases, Concerts. Every other item goes to More: Longest sessions, All stats,
Affinity, Share this page, Settings, Log out.

Group labels change to Listening / Tops / Radar / With people. Settings,
Share and Logout move out of the desktop nav list into the profile card at the
bottom of the sider (§8.2).

### 8.2 Desktop sider (> 900 px), rewrite

Rewritten files: `Sider.tsx`, `SiderCategory`, `SiderTitle` and their CSS
modules.

- Fixed, `--tl-nav-width` wide, `--tl-bg-raised`, right hairline.
- Top: `Emblem` (34 px) + `Wordmark` (19 px high), linking to `/`.
- Search field (the existing `SiderSearch` logic, restyled).
- Grouped nav: overline group labels; items are 40 px rows with an 18 px
  outline icon. The active item uses `--tl-teal-tint` background and teal text.
  Releases shows a gradient count badge (§9.1).
- Bottom: profile card with avatar initial, username, and the app version
  line that the sider already shows (with the update hint when
  `selectUpdateAvailable` is set). The client has no last-sync time, so the
  mockup's "Synced n min ago" line is not shown. A settings icon button on the
  card opens a menu: Settings, Share this page, Log out.
- Icons: keep the `@mui/icons-material` Outlined/filled pairs already used in
  `useLinks`. No new icon dependency.

### 8.3 Mobile (≤ 900 px), new

New components under `src/tunelore/design/`:

- `MobileTopBar`: Emblem (30 px) + Wordmark (16 px) on the left. A page
  action slot on the right, 44 px touch target. It scrolls away with the page;
  it is not sticky.
- `BottomNav`: fixed, `--tl-tabbar-height` +
  `env(safe-area-inset-bottom)`, `--tl-bg-raised` at 94 % opacity with
  backdrop blur and a top hairline. Five tabs, 22 px icon over an 11 px label.
  The active tab is teal. The Releases badge is in the icon's top-right.
- `MoreSheet`: MUI bottom `Drawer` holding the profile row and the More items
  as 52 px rows, with a divider before Share / Settings / Log out.
- `Layout.tsx` renders `BottomNav` instead of the hamburger drawer on mobile,
  and pads the content bottom by tab bar height + safe-area inset. The drawer
  path and the hamburger button in `Header` are removed.

### 8.4 Page header, restyle

`components/Header/Header.tsx` keeps its props (`title`, `subtitle`, `left`,
`tinyTitle`, `hideInterval`) so its 16 callers do not change.

- Overline (interval label, teal) above an H1 title. `subtitle` renders as
  muted meta text.
- Right side: `IntervalSelector` as a segmented control (`MuiToggleButtonGroup`
  look: `--tl-surface` track, the active segment on `--tl-bg` with a teal
  ring), then any `left` / action content.
- The segments are the real presets from `services/intervals.ts`: Today,
  This week, This month, This year, All. A gear button after them opens the
  existing custom-range dialog. `IntervalSelector` swaps its `RadioGroup`
  (desktop) and `Select` (mobile) for one `ToggleButtonGroup`.
- On mobile the segmented control goes full width under the title, with short
  labels: Today / Week / Month / Year / All.

### 8.5 Page grid

- Content padding: 32/40 px desktop, 16 px mobile. Max content width 1440 px.
- Gap between cards: 16 px desktop, 10–12 px mobile.
- Card titles use H2, with an optional "See all" teal link on the right.

## 9. Additions shown in the mockups

The mockups show two things the app does not have today. Both are small,
client-only, and use existing endpoints. Remove them in review if unwanted.

1. **Releases badge.** A count of feed releases whose `releaseDate` is in the
   last 7 days. `Layout` fetches `tuneloreApi.releases` once when it mounts.
   `Layout` stays mounted across route changes, so this is one request per app
   load. Hidden when the count is 0, when the request fails, and for guests.
   Capped at "9+".
2. **Upcoming concerts card on Home.** The next 3 non-hidden concerts from the
   concerts feed: date tile, artist, venue · city. "See all" goes to
   `/concerts`. Hidden when the feed has no upcoming concerts, when the
   request fails, and for guests.

The mockup greeting ("Good morning") and the "Sync now" button on Home are not
part of this project. Home keeps its current title. Sync stays where it is.

## 10. Component restyle sweep

These keep their structure and get token-based styles only:

- `Card`, `TitleCard`, `ChartCard`, `BackgroundCard`, `ImplementedCards/*`:
  surface, 16 px radius, hairline, H2 titles, stat numbers in Manrope
  tabular.
- Charts (`components/charts/*`, Recharts):
  - Single-series charts use teal. The current or most recent period uses the
    gradient; earlier periods use `#2C3A47`.
  - Axes and grid use `--tl-text-faint` and dashed `--tl-border`. Tooltips use
    the `MuiTooltip` style.
  - `services/colors.ts` gets a new categorical palette for multi-series charts
    (stacked bars, repartition). It starts with teal and blue and is built with
    the dataviz skill's validator: distinct in lightness, AA against
    `--tl-surface`. Entries beyond the palette fall back to the existing list.
- Lists and rows (`InlineTrack`, `InlineArtist`, `InlineAlbum`, `History`,
  `Tops` tables): 60 px rows, 8 px cover radius, the rank number in faint
  Manrope, a play-count progress bar in the gradient where Tops shows a ratio.
- Artist images are circular. Album and track covers use an 8–12 px radius.
- Dialogs (`Dialog`, `PlaylistDialog`, `BlacklistArtistDialog`,
  `EventDetailSheet`): the new dialog / bottom-sheet style.
- Tunelore Radar pages (`src/tunelore/**`): the same tokens. Reason badges and
  release-type chips use the chip variants. `RadarEmpty` gets a branded empty
  state (faded emblem instead of `no_data_faded.png`).
- Settings: section cards with overline labels. The selects use the new input
  style.
- Login (`scenes/Account/Login`): the full-bleed brand background, a centered
  460 px card with the splash strip on top, the H1 "Welcome back", the gradient
  "Log in with Spotify" button, and the tagline.
- Fallback cover `no_data.png`: replaced by a neutral `--tl-surface-hover`
  square with a faint note icon (an inline component, no image).

## 11. Upstream-merge footprint

Rewritten (expect conflicts on upstream merges): `Layout.tsx`, `Sider/**`,
`Header.tsx` + CSS, `theme.ts`, `scenes/Account/Login/*`.

Small edits: `App.tsx`, `index.tsx`, `index.css`, `Settings.tsx`,
`services/colors.ts`, `public/index.html`, `public/manifest.json`,
`useLinks.tsx`, `Home.tsx` (one card), and colors in about 15 CSS modules.

New code lives under `src/tunelore/design/`.

Lint rules from the project memory still hold. Run `oxfmt` only on Tunelore
paths (now including `src/tunelore/design`). Never reformat upstream files;
edit them in place.

## 12. Service worker and caching

`public/sw.js` handles push only and caches nothing. Since v0.1.4
(`c4273cb`), the server never caches `index.html`, `sw.js` or the runtime
config. Rsbuild fingerprints JS, CSS and fonts. No service-worker change is
needed. Icons in `public/` keep fixed names, so the icon `<link>` tags and the
manifest entries get a `?v=2` query to bypass stale browser caches. iOS only
picks up a new home-screen icon after the PWA is re-added; the QA checklist
notes this.

## 13. Testing and verification

- Unit tests: the client has no working test runner (`react-scripts` is not
  installed; the build uses Rsbuild). Add `vitest` to the client with
  `"test": "vitest run"`, and add a "Test client" step to CI.
  - Nav split: the tab items, the More items, guest filtering, and badge
    labels at 0 / 5 / 12.
  - The release-count helper for the 7-day window.
  - The upcoming-concerts selector: past events dropped, sorting, limit 3.
  - Token contrast pairs (replaces the separate contrast script below).
  - The categorical chart palette: lightness spread and contrast.
- Build: `pnpm --filter client build` passes. `oxlint` is clean. `oxfmt --check`
  passes on Tunelore paths.
- Visual QA:
  - Screenshots of Home, Tops (songs), Artist page, All stats, Releases,
    Concerts, Settings, Login, More sheet.
  - Viewports 1440×900 and 390×844, using Playwright against a local dev
    server with the existing dev database if available. Otherwise use the
    deployed instance after release.
  - Screenshots are compared side by side with the canvas boards.
- On device: install the PWA on iOS and check the bottom bar safe-area
  padding, the home-screen icon, the splash/background, and the More sheet
  gestures.

## 14. Delivery

- Branch `feat/redesign`. Pushing to main triggers an automatic release, so the
  branch merges to main once, after QA. Implementation phases, each a
  self-contained commit series:
  1. Foundations: fonts, tokens, theme, dark-only cleanup.
  2. Brand assets: icon script, manifest, `Wordmark` / `Emblem`, login.
  3. Navigation: sider, bottom nav, More sheet, header.
  4. Restyle sweep: cards, charts, lists, dialogs, radar pages, settings.
  5. Additions (§9), service worker bump, QA pass.
- The release flow is unchanged: CI → Release bumps the version → Docker.

## 15. Out of scope

- Light theme.
- An SVG redraw of the emblem.
- New pages, merged or split routes, information architecture changes.
- Server changes of any kind.
- Home greeting, a Sync button on Home, and the custom-range picker redesign.
