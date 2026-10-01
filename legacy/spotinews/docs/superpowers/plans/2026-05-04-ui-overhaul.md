# SpotiNews UI Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the MD3 purple theme with Spotify-native branding — signal/broadcast logo mark, Montserrat split-weight wordmark, Spotify color tokens, and generated PWA icons.

**Architecture:** All changes are frontend-only. A shared `Logo.jsx` component holds the SVG mark and wordmark; two layout variants (stacked for login, inline for AppBar). Theme palette swapped in `theme.js`. PWA icons generated once at dev-time via `scripts/gen-icons.mjs` using `@resvg/resvg-js`. No backend or test changes.

**Tech Stack:** React 18, MUI v5, Montserrat via Google Fonts, `@resvg/resvg-js` (icon generation), Vite 5 + vite-plugin-pwa

---

## File Map

| File | Action | What changes |
|---|---|---|
| `package.json` | Modify | Add `@resvg/resvg-js` devDep + `gen-icons` script |
| `scripts/gen-icons.mjs` | Create | Render SVG → PNG at 192 and 512px |
| `client/public/icons/icon-192.png` | Generate | Signal mark, green fill, 192×192 |
| `client/public/icons/icon-512.png` | Generate | Signal mark, green fill, 512×512 |
| `client/src/theme.js` | Modify | Full Spotify palette, Montserrat in typography |
| `client/index.html` | Modify | Add Montserrat Google Fonts; update theme-color meta |
| `client/src/components/Logo.jsx` | Create | `LogoMark` SVG + `LogoWordmark` text components |
| `client/src/pages/Login.jsx` | Modify | Stacked logo lockup, remove MusicNoteIcon |
| `client/src/pages/Feed.jsx` | Modify | Inline logo in AppBar, remove MusicNoteIcon |
| `client/src/components/ReleaseCard.jsx` | Modify | New chip colors: green/grey/outlined |
| `vite.config.mjs` | Modify | `theme_color: '#1DB954'` |

---

### Task 1: Create feature branch

**Files:** (git only)

- [ ] **Step 1: Create and switch to feature branch**

```bash
git checkout -b feature/ui-overhaul
```

Expected: `Switched to a new branch 'feature/ui-overhaul'`

---

### Task 2: Install @resvg/resvg-js + add gen-icons script

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install the package**

```bash
npm install --save-dev @resvg/resvg-js
```

Expected: package added to `node_modules`, `package.json` updated.

- [ ] **Step 2: Add gen-icons script to package.json**

In `package.json`, add to `"scripts"`:

```json
"gen-icons": "node scripts/gen-icons.mjs"
```

Final scripts block:

```json
"scripts": {
  "dev:server": "node --watch src/server.js",
  "dev:client": "vite",
  "dev": "concurrently \"npm run dev:server\" \"npm run dev:client\"",
  "build": "vite build",
  "start": "node src/server.js",
  "test": "vitest run --config vitest.config.mjs",
  "test:watch": "vitest --config vitest.config.mjs",
  "gen-icons": "node scripts/gen-icons.mjs"
}
```

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add @resvg/resvg-js for PWA icon generation"
```

---

### Task 3: Generate PWA icons

**Files:**
- Create: `scripts/gen-icons.mjs`
- Generate: `client/public/icons/icon-192.png`
- Generate: `client/public/icons/icon-512.png`

- [ ] **Step 1: Create scripts/gen-icons.mjs**

```javascript
import { Resvg } from '@resvg/resvg-js'
import { writeFileSync, mkdirSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const SVG = `<svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="32" cy="32" r="30" fill="#1DB954"/>
  <path d="M20 38 Q32 20 44 38" stroke="#121212" stroke-width="4.5" stroke-linecap="round" fill="none"/>
  <path d="M14 44 Q32 14 50 44" stroke="#121212" stroke-width="3.5" stroke-linecap="round" fill="none" opacity="0.7"/>
  <circle cx="32" cy="44" r="4.5" fill="#121212"/>
</svg>`

function render(size) {
  const resvg = new Resvg(SVG, { fitTo: { mode: 'width', value: size } })
  return resvg.render().asPng()
}

const iconsDir = resolve(__dirname, '../client/public/icons')
mkdirSync(iconsDir, { recursive: true })
writeFileSync(resolve(iconsDir, 'icon-192.png'), render(192))
writeFileSync(resolve(iconsDir, 'icon-512.png'), render(512))
console.log('✓ icon-192.png')
console.log('✓ icon-512.png')
```

- [ ] **Step 2: Run the script**

```bash
npm run gen-icons
```

Expected output:
```
✓ icon-192.png
✓ icon-512.png
```

Verify `client/public/icons/icon-192.png` and `icon-512.png` exist and are non-zero bytes:
```bash
ls -lh client/public/icons/
```

- [ ] **Step 3: Commit icons and script**

```bash
git add scripts/gen-icons.mjs client/public/icons/icon-192.png client/public/icons/icon-512.png
git commit -m "feat: generate PWA icons — signal mark, Spotify green"
```

---

### Task 4: Update color palette in theme.js

**Files:**
- Modify: `client/src/theme.js`

- [ ] **Step 1: Replace theme.js entirely**

```javascript
import { createTheme } from '@mui/material/styles'

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#1DB954' },
    secondary: { main: '#B3B3B3' },
    background: { default: '#121212', paper: '#282828' },
    text: { primary: '#FFFFFF', secondary: '#B3B3B3', disabled: '#535353' },
    divider: '#282828',
    success: { main: '#1DB954' },
    error: { main: '#F2B8B5' },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"Roboto", sans-serif',
    h6: { fontWeight: 700 },
  },
  components: {
    MuiCard: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiAppBar: { styleOverrides: { root: { backgroundImage: 'none', backgroundColor: '#121212' } } },
    MuiButton: { styleOverrides: { root: { borderRadius: 50, textTransform: 'none', fontWeight: 700 } } },
  },
})

export default theme
```

- [ ] **Step 2: Verify build compiles**

```bash
npm run build
```

Expected: build succeeds, no errors. (Warnings about chunk size are OK.)

- [ ] **Step 3: Commit**

```bash
git add client/src/theme.js
git commit -m "feat: replace MD3 purple palette with Spotify color tokens"
```

---

### Task 5: Add Montserrat font + update theme-color meta

**Files:**
- Modify: `client/index.html`

- [ ] **Step 1: Update client/index.html**

Replace the entire file:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/png" href="/icons/icon-192.png" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#1DB954" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <title>SpotiNews</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;800&display=swap" rel="stylesheet" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

- [ ] **Step 2: Commit**

```bash
git add client/index.html
git commit -m "feat: add Montserrat font, update theme-color to Spotify green"
```

---

### Task 6: Create shared Logo component

**Files:**
- Create: `client/src/components/Logo.jsx`

- [ ] **Step 1: Create client/src/components/Logo.jsx**

```jsx
export function LogoMark({ size = 32, variant = 'dark' }) {
  const bg = variant === 'green' ? '#1DB954' : '#121212'
  const fg = variant === 'green' ? '#121212' : '#1DB954'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="32" cy="32" r="30" fill={bg} />
      <path d="M20 38 Q32 20 44 38" stroke={fg} strokeWidth="4.5" strokeLinecap="round" />
      <path d="M14 44 Q32 14 50 44" stroke={fg} strokeWidth="3.5" strokeLinecap="round" opacity="0.7" />
      <circle cx="32" cy="44" r="4.5" fill={fg} />
    </svg>
  )
}

export function LogoWordmark({ fontSize = 17 }) {
  return (
    <span
      aria-label="SpotiNews"
      style={{
        fontFamily: "'Montserrat', sans-serif",
        fontSize,
        lineHeight: 1,
        letterSpacing: '-0.3px',
        userSelect: 'none',
      }}
    >
      <span style={{ fontWeight: 400, color: '#FFFFFF' }}>Spoti</span>
      <span style={{ fontWeight: 800, color: '#1DB954' }}>News</span>
    </span>
  )
}
```

- [ ] **Step 2: Verify build still compiles**

```bash
npm run build
```

Expected: succeeds, no errors.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/Logo.jsx
git commit -m "feat: add shared LogoMark and LogoWordmark components"
```

---

### Task 7: Update Login.jsx — stacked logo lockup

**Files:**
- Modify: `client/src/pages/Login.jsx`

- [ ] **Step 1: Replace Login.jsx**

```jsx
import { Box, Button, Typography, Alert } from '@mui/material'
import { useSearchParams } from 'react-router-dom'
import { LogoMark, LogoWordmark } from '../components/Logo'

export default function Login() {
  const [params] = useSearchParams()
  const authError = params.get('auth_error')

  return (
    <Box sx={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', minHeight: '100vh', gap: 3, p: 3,
      bgcolor: 'background.default',
    }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
        <LogoMark size={72} variant="green" />
        <LogoWordmark fontSize={28} />
        <Typography
          sx={{
            fontFamily: "'Montserrat', sans-serif",
            fontSize: 11,
            fontWeight: 400,
            letterSpacing: '2px',
            textTransform: 'uppercase',
            color: '#535353',
          }}
        >
          Release Tracker
        </Typography>
      </Box>

      <Typography variant="body1" color="text.secondary" textAlign="center" maxWidth={300}>
        Never miss a drop from artists you follow.
      </Typography>

      {authError && (
        <Alert severity="error" sx={{ maxWidth: 320, width: '100%' }}>
          Spotify authentication failed. Please try again.
        </Alert>
      )}

      <Button
        variant="contained"
        size="large"
        href="/auth/login"
        sx={{ px: 5, py: 1.5, fontSize: 15 }}
      >
        Connect Spotify
      </Button>
    </Box>
  )
}
```

- [ ] **Step 2: Verify build**

```bash
npm run build
```

Expected: succeeds.

- [ ] **Step 3: Commit**

```bash
git add client/src/pages/Login.jsx
git commit -m "feat: login page — stacked signal logo + Montserrat wordmark"
```

---

### Task 8: Update Feed.jsx — inline logo in AppBar

**Files:**
- Modify: `client/src/pages/Feed.jsx`

- [ ] **Step 1: Replace the AppBar section in Feed.jsx**

Replace the entire file:

```jsx
import { useState, useEffect, useCallback } from 'react'
import {
  Box, Typography, Grid, CircularProgress, Button,
  AppBar, Toolbar, IconButton, Snackbar, Alert,
} from '@mui/material'
import SettingsIcon from '@mui/icons-material/Settings'
import SyncIcon from '@mui/icons-material/Sync'
import { useNavigate } from 'react-router-dom'
import ReleaseCard from '../components/ReleaseCard'
import { LogoMark, LogoWordmark } from '../components/Logo'

function groupReleases(releases) {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const weekAgo = new Date(today); weekAgo.setDate(weekAgo.getDate() - 7)
  const monthAgo = new Date(today); monthAgo.setDate(monthAgo.getDate() - 30)

  const groups = [
    { label: 'Today', items: [] },
    { label: 'This Week', items: [] },
    { label: 'This Month', items: [] },
    { label: 'Older', items: [] },
  ]

  for (const r of releases) {
    const d = new Date(r.release_date + 'T00:00:00')
    if (d >= today) groups[0].items.push(r)
    else if (d >= weekAgo) groups[1].items.push(r)
    else if (d >= monthAgo) groups[2].items.push(r)
    else groups[3].items.push(r)
  }

  return groups.filter(g => g.items.length > 0)
}

export default function Feed() {
  const [releases, setReleases] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [toast, setToast] = useState(null)
  const navigate = useNavigate()

  const loadReleases = useCallback(() => {
    fetch('/api/releases').then(r => r.json()).then(setReleases)
  }, [])

  useEffect(() => { loadReleases() }, [loadReleases])

  const handleSync = async () => {
    setSyncing(true)
    try {
      await fetch('/api/sync', { method: 'POST' })
      setToast({ severity: 'info', message: 'Sync started — check back in a moment' })
      setTimeout(() => { loadReleases(); setSyncing(false) }, 5000)
    } catch {
      setSyncing(false)
    }
  }

  if (!releases) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <CircularProgress color="primary" />
      </Box>
    )
  }

  const groups = groupReleases(releases)

  return (
    <Box sx={{ pb: 4, minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="sticky" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
        <Toolbar sx={{ gap: 1 }}>
          <LogoMark size={28} variant="dark" />
          <Box sx={{ flex: 1 }}>
            <LogoWordmark fontSize={17} />
          </Box>
          <IconButton onClick={handleSync} disabled={syncing} title="Sync now" size="small">
            <SyncIcon sx={{ animation: syncing ? 'spin 1s linear infinite' : 'none' }} />
          </IconButton>
          <IconButton onClick={() => navigate('/settings')} title="Settings" size="small">
            <SettingsIcon />
          </IconButton>
        </Toolbar>
      </AppBar>

      <style>{`@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }`}</style>

      {releases.length === 0 ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '70vh', gap: 2 }}>
          <LogoMark size={64} variant="dark" />
          <Typography color="text.secondary">No releases yet.</Typography>
          <Button variant="contained" onClick={handleSync} disabled={syncing} startIcon={<SyncIcon />}>
            Sync now
          </Button>
        </Box>
      ) : (
        <Box sx={{ maxWidth: 1200, mx: 'auto', px: { xs: 1.5, sm: 3 }, mt: 2 }}>
          {groups.map(({ label, items }) => (
            <Box key={label} sx={{ mb: 4 }}>
              <Typography
                variant="overline"
                color="primary.main"
                fontWeight="bold"
                sx={{ px: 0.5, letterSpacing: 1.5 }}
              >
                {label}
              </Typography>
              <Grid container spacing={{ xs: 1, sm: 1.5 }} sx={{ mt: 0.5 }}>
                {items.map(r => (
                  <Grid item xs={12} md={6} lg={4} key={r.id}>
                    <ReleaseCard release={r} />
                  </Grid>
                ))}
              </Grid>
            </Box>
          ))}
        </Box>
      )}

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast(null)}>
        <Alert severity={toast?.severity} onClose={() => setToast(null)}>{toast?.message}</Alert>
      </Snackbar>
    </Box>
  )
}
```

- [ ] **Step 2: Verify build**

```bash
npm run build
```

Expected: succeeds.

- [ ] **Step 3: Commit**

```bash
git add client/src/pages/Feed.jsx
git commit -m "feat: feed AppBar — inline signal logo + Montserrat wordmark"
```

---

### Task 9: Update ReleaseCard.jsx chip styles

**Files:**
- Modify: `client/src/components/ReleaseCard.jsx`

- [ ] **Step 1: Replace TYPE_COLORS, TYPE_BG, and chip sx in ReleaseCard.jsx**

Replace the entire file:

```jsx
import { Card, CardContent, CardMedia, Typography, Chip, Box, useTheme, useMediaQuery } from '@mui/material'
import AlbumIcon from '@mui/icons-material/Album'
import { formatDistanceToNow, parseISO } from 'date-fns'

const CHIP_STYLES = {
  album: { bgcolor: '#1DB954', color: '#121212', border: 'none' },
  single: { bgcolor: '#535353', color: '#FFFFFF', border: 'none' },
  ep:     { bgcolor: 'transparent', color: '#B3B3B3', border: '1px solid #535353' },
}

const COVER_BG = {
  album: '#1a3d28',
  single: '#2e2e2e',
  ep:     '#2a2a2a',
}

export default function ReleaseCard({ release }) {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const imgSize = isMobile ? 56 : 80

  const handleClick = () => {
    const uri = release.spotify_uri
    window.location.href = uri
    setTimeout(() => window.open(release.spotify_url, '_blank'), 600)
  }

  let relativeDate = ''
  try {
    relativeDate = formatDistanceToNow(parseISO(release.release_date), { addSuffix: true })
  } catch {
    relativeDate = release.release_date
  }

  const chipStyle = CHIP_STYLES[release.type] || CHIP_STYLES.single

  return (
    <Card
      onClick={handleClick}
      elevation={0}
      sx={{
        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 1.5,
        p: 1, border: '1px solid', borderColor: 'divider',
        transition: 'opacity 0.15s', '&:hover': { opacity: 0.8 },
        '&:active': { opacity: 0.6 },
      }}
    >
      {release.cover_url ? (
        <CardMedia
          component="img"
          image={release.cover_url}
          alt={release.title}
          sx={{ width: imgSize, height: imgSize, borderRadius: 1.5, flexShrink: 0 }}
        />
      ) : (
        <Box sx={{
          width: imgSize, height: imgSize, borderRadius: 1.5, flexShrink: 0,
          bgcolor: COVER_BG[release.type] || '#2e2e2e',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <AlbumIcon sx={{ color: '#535353', fontSize: imgSize * 0.5 }} />
        </Box>
      )}
      <CardContent sx={{ flex: 1, p: '4px !important', overflow: 'hidden' }}>
        <Typography variant="body2" fontWeight="600" noWrap title={release.title}>
          {release.title}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap display="block">
          {release.artist_name}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
          <Chip
            label={release.type.toUpperCase()}
            size="small"
            sx={{
              ...chipStyle,
              height: 18,
              fontSize: '0.6rem',
              borderRadius: 1,
              '& .MuiChip-label': { px: 0.75 },
            }}
          />
          <Typography variant="caption" color="text.disabled">{relativeDate}</Typography>
        </Box>
      </CardContent>
    </Card>
  )
}
```

- [ ] **Step 2: Verify build**

```bash
npm run build
```

Expected: succeeds.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ReleaseCard.jsx
git commit -m "feat: release cards — Spotify green/grey/outlined type chips"
```

---

### Task 10: Update vite.config.mjs PWA theme_color

**Files:**
- Modify: `vite.config.mjs`

- [ ] **Step 1: Update theme_color in vite.config.mjs**

Change line `theme_color: '#6650A4'` to `theme_color: '#1DB954'`:

```javascript
manifest: {
  name: 'SpotiNews',
  short_name: 'SpotiNews',
  display: 'standalone',
  background_color: '#121212',
  theme_color: '#1DB954',
  start_url: '/',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
},
```

Note: also update `background_color` from `'#1C1B1F'` to `'#121212'` to match the new app background.

- [ ] **Step 2: Final build verification**

```bash
npm run build
```

Expected: succeeds. Check `dist/manifest.webmanifest` contains `"theme_color":"#1DB954"`:

```bash
grep theme_color dist/manifest.webmanifest
```

Expected: `"theme_color":"#1DB954"`

- [ ] **Step 3: Commit**

```bash
git add vite.config.mjs
git commit -m "feat: update PWA manifest — Spotify green theme, dark background"
```

---

### Task 11: Merge to main

**Files:** (git only)

- [ ] **Step 1: Run full test suite to confirm no regressions**

```bash
npm test
```

Expected: all tests pass (backend/server tests unaffected by frontend changes).

- [ ] **Step 2: Merge feature branch**

```bash
git checkout main
git merge --no-ff feature/ui-overhaul -m "feat: Spotify-native UI — signal logo, Montserrat wordmark, green palette"
```

- [ ] **Step 3: Delete feature branch**

```bash
git branch -d feature/ui-overhaul
```
