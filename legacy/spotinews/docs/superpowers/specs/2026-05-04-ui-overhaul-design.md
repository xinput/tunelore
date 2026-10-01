# SpotiNews UI Overhaul — Design Spec
_2026-05-04_

## Summary

Replace the current MD3-purple MUI theme with a Spotify-native visual identity: signal/broadcast logo mark, split-weight Montserrat wordmark, and exact Spotify color tokens. Outcome: the app reads as a natural companion to Spotify, not a generic Material app.

---

## 1. Logo Mark

**Concept:** Signal/broadcast — concentric WiFi-style arcs above a dot, inside a filled circle. Communicates "stay updated / receive signal." Distinct from Spotify's wave mark but in the same visual family.

**Two variants:**

| Variant | Usage | Fill |
|---|---|---|
| Green circle, dark arcs | PWA icon (192, 512), login hero | `#1DB954` bg, `#121212` arcs |
| Dark circle, green arcs | AppBar inline, any dark-surface placement | `#121212` bg, `#1DB954` arcs |

**SVG geometry (64×64 viewBox):**
```
Outer circle: cx=32 cy=32 r=30
Arc 1 (inner): M20 38 Q32 20 44 38  stroke-width=4.5  opacity=1.0
Arc 2 (outer): M14 44 Q32 14 50 44  stroke-width=3.5  opacity=0.7
Dot: cx=32 cy=44 r=4.5
```
All strokes: `stroke-linecap="round"`, no fill.

**PWA icons:** Render SVG (green-fill variant) to PNG at 192×192 and 512×512 using a build-time Node script (`scripts/gen-icons.mjs`) with the `sharp` package. The 512×512 icon doubles as the maskable icon (safe area is the inner 80% — the mark fits within it).

---

## 2. Wordmark

**Font:** Montserrat, loaded from Google Fonts (`weights=400,800`). Applied only to the wordmark — body copy stays system sans-serif.

**Treatment:** `Spoti` weight-400 `#FFFFFF` + `News` weight-800 `#1DB954`. No uppercase transform, no letter-spacing modification.

```html
<span style="font-family: Montserrat; font-weight: 400; color: #FFFFFF">Spoti</span>
<span style="font-family: Montserrat; font-weight: 800; color: #1DB954">News</span>
```

**Two layouts:**

| Layout | Usage | Icon size | Font size |
|---|---|---|---|
| Stacked (icon above, wordmark below) | Login hero only | 72×72 | 28px |
| Inline (icon left, wordmark right) | AppBar | 28×28 | 17px |

Login page also shows a sub-tagline below the wordmark: `"Release Tracker"` in `Montserrat 400, 11px, #535353, letter-spacing: 2px, uppercase`.

---

## 3. Color Palette

Full Spotify token set. All existing MD3 purple (`#6650A4`) references replaced.

| Token | Value | Role |
|---|---|---|
| `primary.main` | `#1DB954` | Buttons, chips, active states, wordmark accent |
| `background.default` | `#121212` | App background |
| `background.paper` | `#282828` | Cards, AppBar, surfaces |
| `text.primary` | `#FFFFFF` | Headings, body |
| `text.secondary` | `#B3B3B3` | Artist names, timestamps, captions |
| `divider` | `#282828` | Borders, separators |
| `text.disabled` | `#535353` | Disabled text, section divider lines |

`theme_color` in `vite.config.mjs` PWA manifest: `#1DB954` (was `#6650A4`).

---

## 4. Release Type Chips

Old per-type purple/teal colors removed. New unified scheme:

| Type | Style |
|---|---|
| ALBUM | `bgcolor: #1DB954`, `color: #121212` — filled green |
| SINGLE | `bgcolor: #535353`, `color: #FFFFFF` — filled grey |
| EP | `bgcolor: transparent`, `border: 1px solid #535353`, `color: #B3B3B3` — outlined |

---

## 5. Files Changed

| File | Change |
|---|---|
| `client/src/theme.js` | Replace full palette with Spotify tokens |
| `client/index.html` | Add Montserrat Google Fonts `<link>` |
| `client/src/pages/Login.jsx` | Stacked logo lockup, SVG mark, Montserrat wordmark |
| `client/src/pages/Feed.jsx` | Inline logo in AppBar (SVG + wordmark), remove MusicNoteIcon |
| `client/src/components/ReleaseCard.jsx` | New TYPE_COLORS/TYPE_BG, updated chip styles |
| `client/public/icons/icon-192.png` | Generated from SVG via `scripts/gen-icons.mjs` |
| `client/public/icons/icon-512.png` | Generated from SVG via `scripts/gen-icons.mjs` |
| `vite.config.mjs` | `theme_color: '#1DB954'` |
| `scripts/gen-icons.mjs` | New: render SVG→PNG with `sharp` |
| `package.json` | Add `sharp` as devDependency |

---

## 6. Out of Scope

- Font change for body/UI text (stays Roboto/system)
- Settings page layout changes
- Any backend changes
- Animations or transitions beyond existing hover states
