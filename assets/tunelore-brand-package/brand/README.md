# Tunelore Brand Assets

Tunelore is a self-hosted Spotify companion for long-term listening history,
artist releases, and concert alerts.

## Included

### Logos
The SVG files are the masters. Use them wherever SVG works.

- `tunelore-emblem.svg` — standalone emblem
- `tunelore-emblem-small.svg` — simplified emblem for 32px and below
- `tunelore-emblem-light.svg`, `tunelore-emblem-dark.svg` — one colour, for
  dark and light backgrounds
- `tunelore-wordmark.svg` — wordmark, for dark backgrounds
- `tunelore-logo.svg`, `tunelore-logo-light.svg`, `tunelore-logo-dark.svg` —
  emblem and wordmark together (generated)
- `*-transparent.png` — PNG exports of the above (generated)

### Icons
- `tunelore-app-icon-1024.png` — application icon
- favicon PNGs from 16px through 512px

### Backgrounds
- `tunelore-splash-login-1920x390.png` — splash/login banner
- `tunelore-background-1920x1080.png` — clean dark UI background

### Brand system
- `palette.json` — machine-readable color tokens
- `tunelore.css` — CSS custom properties
- `tunelore-brand-board.png` at the package root is the original concept. Its
  logos are superseded by the SVG masters.

## Color system

- Primary accent: #00E5AB
- Secondary accent: #3B82F6
- Background: #0B0F14
- Surface/UI: #1A1F26
- Primary text: #E5E7EB

## Suggested usage

Use the teal→blue gradient primarily for brand accents, active states,
data highlights, and the emblem. Keep the application predominantly dark
and neutral so listening statistics, album artwork, and artist imagery
remain visually dominant.

## Changing a logo

Edit the emblem or wordmark master, then run `node scripts/brand-icons.mjs`. It
rebuilds the logos, icons, login banner and link preview in this package, the
client and the server. Raise the `?v=` of the icons in `index.html` and
`manifest.json` so browsers load the new ones. The playlist covers are rendered
from `docs/covers`; the weekly cover has no source file and was edited directly.
