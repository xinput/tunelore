# SpotiNews Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a self-hosted PWA + REST API that replaces Spotify's removed "following releases" feature, running as a single Docker container on a Raspberry Pi.

**Architecture:** Node.js/Express backend (CommonJS) serves a React/Vite PWA from the `dist/` build folder. SQLite stores tokens, releases, push subscriptions, and settings. A node-cron job fires daily to sync new releases from followed Spotify artists and send notifications via Web Push (VAPID) and ntfy.

**Tech Stack:** Node.js 20, Express 4, better-sqlite3, node-cron, web-push, React 18, Vite 5, MUI v5, vite-plugin-pwa, Workbox 7, date-fns, Vitest, supertest

---

## File Map

```
spotinews/
├── package.json
├── vite.config.mjs          # Vite build config (root: client/, out: dist/)
├── vitest.config.mjs        # Backend test config
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── .env.example
├── .gitignore
├── data/                    # Docker volume — gitignored
│   └── spotinews.db
├── dist/                    # Vite build output — gitignored
├── src/
│   ├── server.js            # Express app + all routes
│   ├── db.js                # SQLite schema + all queries
│   ├── spotify.js           # Spotify OAuth + API calls
│   ├── sync.js              # Core sync logic (testable, no cron)
│   ├── scheduler.js         # node-cron wrapper around sync.js
│   └── notifications.js     # web-push + ntfy
├── tests/
│   ├── db.test.js
│   ├── spotify.test.js
│   ├── notifications.test.js
│   ├── sync.test.js
│   └── server.test.js
└── client/
    ├── index.html
    └── src/
        ├── main.jsx         # Entry point + SW registration
        ├── App.jsx          # Router + ThemeProvider + auth guard
        ├── theme.js         # MUI dark MD3-style theme
        ├── sw.js            # Service worker source (push + precache)
        ├── pages/
        │   ├── Login.jsx
        │   ├── Feed.jsx     # Timeline-grouped release feed
        │   └── Settings.jsx # ntfy, VAPID, manual sync
        └── components/
            └── ReleaseCard.jsx
```

---

## Task 1: Project Scaffold

**Files:**
- Create: `package.json`
- Create: `vite.config.mjs`
- Create: `vitest.config.mjs`
- Create: `.env.example`
- Create: `.gitignore`
- Create: `client/index.html`
- Create: `client/src/.gitkeep` (directory placeholder)

- [ ] **Step 1: Create package.json**

```json
{
  "name": "spotinews",
  "version": "1.0.0",
  "description": "Self-hosted Spotify release tracker PWA",
  "main": "src/server.js",
  "scripts": {
    "dev:server": "node --watch src/server.js",
    "dev:client": "vite",
    "dev": "concurrently \"npm run dev:server\" \"npm run dev:client\"",
    "build": "vite build",
    "start": "node src/server.js",
    "test": "vitest run --config vitest.config.mjs",
    "test:watch": "vitest --config vitest.config.mjs"
  },
  "dependencies": {
    "better-sqlite3": "^9.4.3",
    "express": "^4.18.2",
    "node-cron": "^3.0.3",
    "web-push": "^3.6.7"
  },
  "devDependencies": {
    "@emotion/react": "^11.11.3",
    "@emotion/styled": "^11.11.0",
    "@mui/icons-material": "^5.15.10",
    "@mui/material": "^5.15.10",
    "@vitejs/plugin-react": "^4.3.1",
    "concurrently": "^8.2.2",
    "date-fns": "^3.6.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.23.0",
    "supertest": "^6.3.4",
    "vite": "^5.2.0",
    "vite-plugin-pwa": "^0.20.0",
    "vitest": "^1.5.0",
    "workbox-precaching": "^7.0.0"
  }
}
```

- [ ] **Step 2: Create vite.config.mjs**

```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  root: 'client',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/auth': 'http://localhost:3000',
    },
  },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectManifest: { rollupFormat: 'iife' },
      manifest: {
        name: 'SpotiNews',
        short_name: 'SpotiNews',
        display: 'standalone',
        background_color: '#1C1B1F',
        theme_color: '#6650A4',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
```

- [ ] **Step 3: Create vitest.config.mjs**

```js
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
})
```

- [ ] **Step 4: Create .env.example**

```
SPOTIFY_CLIENT_ID=your_client_id_here
SPOTIFY_CLIENT_SECRET=your_client_secret_here
NTFY_URL=http://192.168.1.x:8080
NTFY_TOPIC=spotinews
PORT=3000
HOST=0.0.0.0
CRON_SCHEDULE=0 8 * * *
# REDIRECT_URI override (optional — auto-detected from HOST/PORT if omitted)
# REDIRECT_URI=http://192.168.1.x:3000/auth/callback
```

- [ ] **Step 5: Create .gitignore**

```
node_modules/
dist/
data/
.env
*.db
```

- [ ] **Step 6: Create client/index.html**

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/png" href="/icons/icon-192.png" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#6650A4" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <title>SpotiNews</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

- [ ] **Step 7: Create placeholder PWA icons**

Create `client/public/icons/` directory.
Generate a minimal SVG icon and save as both sizes — the server step will handle real icon generation; for now a placeholder avoids build errors.

```bash
mkdir -p client/public/icons
# Create a minimal 1x1 purple PNG placeholder (replace with real icons before deploy)
node -e "
const { createCanvas } = require('canvas');
" 2>/dev/null || true
```

Since canvas may not be installed, create the directories and add a note:

```bash
mkdir -p client/public/icons
echo "Replace these with real 192x192 and 512x512 PNG icons before deploying." > client/public/icons/README.txt
```

You can generate proper icons at https://realfavicongenerator.net or use any 192×192 and 512×512 PNG files you have. Copy them to `client/public/icons/icon-192.png` and `client/public/icons/icon-512.png`.

- [ ] **Step 8: Create directories**

```bash
mkdir -p src tests client/src/pages client/src/components data
```

- [ ] **Step 9: Install dependencies**

```bash
npm install
```

Expected: `node_modules/` created, no errors.

- [ ] **Step 10: Commit**

```bash
git init
git add package.json vite.config.mjs vitest.config.mjs .env.example .gitignore client/index.html client/public/
git commit -m "chore: project scaffold"
```

---

## Task 2: Database Layer

**Files:**
- Create: `src/db.js`
- Create: `tests/db.test.js`

- [ ] **Step 1: Write the failing test**

```js
// tests/db.test.js
const path = require('path')

beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
})

afterEach(() => {
  delete process.env.DB_PATH
})

describe('tokens', () => {
  it('saves and retrieves tokens', () => {
    const db = require('../src/db')
    db.saveTokens({ accessToken: 'acc', refreshToken: 'ref', expiresAt: 9999999 })
    const t = db.getTokens()
    expect(t.access_token).toBe('acc')
    expect(t.refresh_token).toBe('ref')
    expect(t.expires_at).toBe(9999999)
  })

  it('overwrites tokens on second save', () => {
    const db = require('../src/db')
    db.saveTokens({ accessToken: 'acc1', refreshToken: 'ref1', expiresAt: 1 })
    db.saveTokens({ accessToken: 'acc2', refreshToken: 'ref2', expiresAt: 2 })
    expect(db.getTokens().access_token).toBe('acc2')
  })

  it('clearTokens removes tokens', () => {
    const db = require('../src/db')
    db.saveTokens({ accessToken: 'a', refreshToken: 'b', expiresAt: 1 })
    db.clearTokens()
    expect(db.getTokens()).toBeUndefined()
  })
})

describe('releases', () => {
  it('inserts and retrieves a release', () => {
    const db = require('../src/db')
    db.insertRelease({
      id: 'abc123', artistId: 'art1', artistName: 'Artist', title: 'Album',
      type: 'album', releaseDate: '2024-01-01', spotifyUrl: 'https://spotify.com/album/abc123',
      spotifyUri: 'spotify:album:abc123', coverUrl: null,
    })
    const releases = db.getReleases()
    expect(releases).toHaveLength(1)
    expect(releases[0].title).toBe('Album')
  })

  it('ignores duplicate releases', () => {
    const db = require('../src/db')
    const release = {
      id: 'dup1', artistId: 'a', artistName: 'A', title: 'T', type: 'single',
      releaseDate: '2024-01-01', spotifyUrl: 'https://s', spotifyUri: 'spotify:album:dup1', coverUrl: null,
    }
    db.insertRelease(release)
    db.insertRelease(release)
    expect(db.getReleases()).toHaveLength(1)
  })

  it('getUnnotifiedReleases returns only notified_at NULL', () => {
    const db = require('../src/db')
    db.insertRelease({ id: 'r1', artistId: 'a', artistName: 'A', title: 'T1', type: 'album', releaseDate: '2024-01-01', spotifyUrl: 'https://s', spotifyUri: 'spotify:album:r1', coverUrl: null })
    db.insertRelease({ id: 'r2', artistId: 'a', artistName: 'A', title: 'T2', type: 'album', releaseDate: '2024-01-02', spotifyUrl: 'https://s', spotifyUri: 'spotify:album:r2', coverUrl: null })
    db.markNotified('r1')
    const unnotified = db.getUnnotifiedReleases()
    expect(unnotified).toHaveLength(1)
    expect(unnotified[0].id).toBe('r2')
  })
})

describe('push subscriptions', () => {
  it('saves and retrieves subscriptions', () => {
    const db = require('../src/db')
    db.savePushSubscription({ endpoint: 'https://push.example/1', p256dh: 'key', auth: 'auth' })
    expect(db.getPushSubscriptions()).toHaveLength(1)
  })

  it('ignores duplicate endpoint', () => {
    const db = require('../src/db')
    db.savePushSubscription({ endpoint: 'https://push.example/1', p256dh: 'k', auth: 'a' })
    db.savePushSubscription({ endpoint: 'https://push.example/1', p256dh: 'k2', auth: 'a2' })
    expect(db.getPushSubscriptions()).toHaveLength(1)
  })

  it('deletePushSubscription removes by endpoint', () => {
    const db = require('../src/db')
    db.savePushSubscription({ endpoint: 'https://push.example/del', p256dh: 'k', auth: 'a' })
    db.deletePushSubscription('https://push.example/del')
    expect(db.getPushSubscriptions()).toHaveLength(0)
  })
})

describe('settings', () => {
  it('saves and retrieves a setting', () => {
    const db = require('../src/db')
    db.setSetting('test_key', 'test_value')
    expect(db.getSetting('test_key')).toBe('test_value')
  })

  it('overwrites existing setting', () => {
    const db = require('../src/db')
    db.setSetting('k', 'v1')
    db.setSetting('k', 'v2')
    expect(db.getSetting('k')).toBe('v2')
  })

  it('returns null for missing setting', () => {
    const db = require('../src/db')
    expect(db.getSetting('nonexistent')).toBeNull()
  })
})
```

- [ ] **Step 2: Run test, expect failure**

```bash
npm test -- --reporter=verbose 2>&1 | head -30
```

Expected: `Cannot find module '../src/db'`

- [ ] **Step 3: Implement db.js**

```js
// src/db.js
const Database = require('better-sqlite3')
const path = require('path')

let db

function getDb() {
  if (!db) {
    const dbPath = process.env.DB_PATH || path.join(__dirname, '../data/spotinews.db')
    db = new Database(dbPath)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    initSchema(db)
  }
  return db
}

function initSchema(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS tokens (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      access_token TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS releases (
      id TEXT PRIMARY KEY,
      artist_id TEXT NOT NULL,
      artist_name TEXT NOT NULL,
      title TEXT NOT NULL,
      type TEXT NOT NULL,
      release_date TEXT NOT NULL,
      spotify_url TEXT NOT NULL,
      spotify_uri TEXT NOT NULL,
      cover_url TEXT,
      notified_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
}

function saveTokens({ accessToken, refreshToken, expiresAt }) {
  getDb().prepare(`
    INSERT INTO tokens (id, access_token, refresh_token, expires_at) VALUES (1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token,
      expires_at = excluded.expires_at
  `).run(accessToken, refreshToken, expiresAt)
}

function getTokens() {
  return getDb().prepare('SELECT * FROM tokens WHERE id = 1').get()
}

function clearTokens() {
  getDb().prepare('DELETE FROM tokens').run()
}

function insertRelease(r) {
  return getDb().prepare(`
    INSERT OR IGNORE INTO releases
      (id, artist_id, artist_name, title, type, release_date, spotify_url, spotify_uri, cover_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(r.id, r.artistId, r.artistName, r.title, r.type, r.releaseDate, r.spotifyUrl, r.spotifyUri, r.coverUrl || null)
}

function getUnnotifiedReleases() {
  return getDb().prepare('SELECT * FROM releases WHERE notified_at IS NULL ORDER BY release_date DESC').all()
}

function markNotified(id) {
  getDb().prepare('UPDATE releases SET notified_at = ? WHERE id = ?').run(Date.now(), id)
}

function getReleases() {
  return getDb().prepare('SELECT * FROM releases ORDER BY release_date DESC').all()
}

function savePushSubscription({ endpoint, p256dh, auth }) {
  getDb().prepare(`
    INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(endpoint) DO NOTHING
  `).run(endpoint, p256dh, auth, Date.now())
}

function deletePushSubscription(endpoint) {
  getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint)
}

function getPushSubscriptions() {
  return getDb().prepare('SELECT * FROM push_subscriptions').all()
}

function getSetting(key) {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key)
  return row ? row.value : null
}

function setSetting(key, value) {
  getDb().prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value))
}

module.exports = {
  getDb, saveTokens, getTokens, clearTokens,
  insertRelease, getUnnotifiedReleases, markNotified, getReleases,
  savePushSubscription, deletePushSubscription, getPushSubscriptions,
  getSetting, setSetting,
}
```

- [ ] **Step 4: Run tests, expect pass**

```bash
npm test -- --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|✓|×)"
```

Expected: all db tests passing.

- [ ] **Step 5: Commit**

```bash
git add src/db.js tests/db.test.js
git commit -m "feat: database layer with SQLite"
```

---

## Task 3: Spotify OAuth + Token Management

**Files:**
- Create: `src/spotify.js`
- Create: `tests/spotify.test.js`

- [ ] **Step 1: Write failing tests for OAuth**

```js
// tests/spotify.test.js
beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  process.env.SPOTIFY_CLIENT_ID = 'test_client_id'
  process.env.SPOTIFY_CLIENT_SECRET = 'test_secret'
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.DB_PATH
  delete process.env.SPOTIFY_CLIENT_ID
  delete process.env.SPOTIFY_CLIENT_SECRET
})

describe('getAuthUrl', () => {
  it('returns Spotify authorize URL with correct params', () => {
    const { getAuthUrl } = require('../src/spotify')
    const { url, state } = getAuthUrl('http://localhost:3000/auth/callback')
    expect(url).toContain('accounts.spotify.com/authorize')
    expect(url).toContain('client_id=test_client_id')
    expect(url).toContain('user-follow-read')
    expect(url).toContain(`state=${state}`)
    expect(state).toHaveLength(32)
  })
})

describe('exchangeCode', () => {
  it('stores tokens and returns data on success', async () => {
    const db = require('../src/db')
    const { exchangeCode } = require('../src/spotify')
    const expiresIn = 3600

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        access_token: 'acc_tok',
        refresh_token: 'ref_tok',
        expires_in: expiresIn,
      }),
    })

    await exchangeCode('auth_code', 'http://localhost:3000/auth/callback')

    const tokens = db.getTokens()
    expect(tokens.access_token).toBe('acc_tok')
    expect(tokens.refresh_token).toBe('ref_tok')
    expect(tokens.expires_at).toBeGreaterThan(Date.now())
  })

  it('throws on non-ok response', async () => {
    const { exchangeCode } = require('../src/spotify')
    fetch.mockResolvedValueOnce({ ok: false, status: 400 })
    await expect(exchangeCode('bad_code', 'http://localhost')).rejects.toThrow('400')
  })
})

describe('getValidToken', () => {
  it('returns current token when not expired', async () => {
    const db = require('../src/db')
    const { getValidToken } = require('../src/spotify')
    db.saveTokens({ accessToken: 'valid_tok', refreshToken: 'ref', expiresAt: Date.now() + 3600000 })
    const token = await getValidToken()
    expect(token).toBe('valid_tok')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('refreshes token when near expiry', async () => {
    const db = require('../src/db')
    const { getValidToken } = require('../src/spotify')
    db.saveTokens({ accessToken: 'old_tok', refreshToken: 'ref_tok', expiresAt: Date.now() + 30000 })

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ access_token: 'new_tok', expires_in: 3600 }),
    })

    const token = await getValidToken()
    expect(token).toBe('new_tok')
  })

  it('throws when no tokens stored', async () => {
    const { getValidToken } = require('../src/spotify')
    await expect(getValidToken()).rejects.toThrow('Not authenticated')
  })
})
```

- [ ] **Step 2: Run test, expect failure**

```bash
npm test -- --reporter=verbose 2>&1 | head -20
```

Expected: `Cannot find module '../src/spotify'`

- [ ] **Step 3: Implement Spotify OAuth in src/spotify.js**

```js
// src/spotify.js
const crypto = require('crypto')
const db = require('./db')

const SPOTIFY_API = 'https://api.spotify.com/v1'
const SPOTIFY_AUTH = 'https://accounts.spotify.com'
const SCOPES = 'user-follow-read'

function authHeader() {
  return `Basic ${Buffer.from(
    `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
  ).toString('base64')}`
}

function getAuthUrl(redirectUri) {
  const state = crypto.randomBytes(16).toString('hex')
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.SPOTIFY_CLIENT_ID,
    scope: SCOPES,
    redirect_uri: redirectUri,
    state,
  })
  return { url: `${SPOTIFY_AUTH}/authorize?${params}`, state }
}

async function exchangeCode(code, redirectUri) {
  const res = await fetch(`${SPOTIFY_AUTH}/api/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: authHeader(),
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
  })
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status}`)
  const data = await res.json()
  db.saveTokens({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  })
  return data
}

async function _doRefresh(refreshToken) {
  const res = await fetch(`${SPOTIFY_AUTH}/api/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: authHeader(),
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  })
  if (!res.ok) {
    db.clearTokens()
    throw new Error(`Token refresh failed: ${res.status}`)
  }
  const data = await res.json()
  db.saveTokens({
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  })
  return data.access_token
}

async function getValidToken() {
  const tokens = db.getTokens()
  if (!tokens) throw new Error('Not authenticated')
  if (tokens.expires_at - Date.now() < 60_000) return _doRefresh(tokens.refresh_token)
  return tokens.access_token
}

module.exports = { getAuthUrl, exchangeCode, getValidToken, _doRefresh }
```

- [ ] **Step 4: Run tests, expect pass**

```bash
npm test -- --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|✓|×|spotify)"
```

Expected: all spotify OAuth tests passing.

- [ ] **Step 5: Commit**

```bash
git add src/spotify.js tests/spotify.test.js
git commit -m "feat: Spotify OAuth and token management"
```

---

## Task 4: Spotify API Methods

**Files:**
- Modify: `src/spotify.js`
- Modify: `tests/spotify.test.js`

- [ ] **Step 1: Add failing tests for API methods**

Append to `tests/spotify.test.js`:

```js
describe('getFollowedArtists', () => {
  it('returns all artists across pages', async () => {
    const db = require('../src/db')
    const { getFollowedArtists } = require('../src/spotify')
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })

    fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          artists: {
            items: [{ id: 'a1', name: 'Artist 1' }, { id: 'a2', name: 'Artist 2' }],
            next: 'https://api.spotify.com/v1/me/following?type=artist&after=a2',
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          artists: { items: [{ id: 'a3', name: 'Artist 3' }], next: null },
        }),
      })

    const artists = await getFollowedArtists()
    expect(artists).toHaveLength(3)
    expect(artists[2].name).toBe('Artist 3')
  })
})

describe('getArtistAlbums', () => {
  it('returns albums newer than since date', async () => {
    const db = require('../src/db')
    const { getArtistAlbums } = require('../src/spotify')
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        items: [
          { id: 'alb1', name: 'New Album', album_type: 'album', total_tracks: 10, release_date: '2024-03-01', external_urls: { spotify: 'https://open.spotify.com/album/alb1' }, uri: 'spotify:album:alb1', images: [{ url: 'https://img' }] },
          { id: 'old1', name: 'Old Album', album_type: 'album', total_tracks: 8, release_date: '2023-01-01', external_urls: { spotify: 'https://open.spotify.com/album/old1' }, uri: 'spotify:album:old1', images: [] },
        ],
      }),
    })

    const albums = await getArtistAlbums('artist1', '2024-01-01')
    expect(albums).toHaveLength(1)
    expect(albums[0].title).toBe('New Album')
    expect(albums[0].type).toBe('album')
  })

  it('classifies single with >2 tracks as ep', async () => {
    const db = require('../src/db')
    const { getArtistAlbums } = require('../src/spotify')
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        items: [
          { id: 'ep1', name: 'My EP', album_type: 'single', total_tracks: 5, release_date: '2024-03-15', external_urls: { spotify: 'https://open.spotify.com/album/ep1' }, uri: 'spotify:album:ep1', images: [] },
          { id: 's1', name: 'A Single', album_type: 'single', total_tracks: 1, release_date: '2024-03-10', external_urls: { spotify: 'https://open.spotify.com/album/s1' }, uri: 'spotify:album:s1', images: [] },
        ],
      }),
    })

    const albums = await getArtistAlbums('artist1', '2024-01-01')
    expect(albums.find(a => a.id === 'ep1').type).toBe('ep')
    expect(albums.find(a => a.id === 's1').type).toBe('single')
  })

  it('throws rate limit error on 429', async () => {
    const db = require('../src/db')
    const { getArtistAlbums } = require('../src/spotify')
    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    fetch.mockResolvedValueOnce({ ok: false, status: 429 })

    await expect(getArtistAlbums('a', '2024-01-01')).rejects.toMatchObject({ status: 429 })
  })
})
```

- [ ] **Step 2: Run test, expect failure**

```bash
npm test -- --reporter=verbose 2>&1 | grep -E "(getFollowedArtists|getArtistAlbums|FAIL)"
```

Expected: `getFollowedArtists is not a function` or similar.

- [ ] **Step 3: Add API methods to src/spotify.js**

Append to `src/spotify.js` before `module.exports`:

```js
async function getFollowedArtists() {
  const token = await getValidToken()
  const artists = []
  let url = `${SPOTIFY_API}/me/following?type=artist&limit=50`
  while (url) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) throw new Error(`Followed artists request failed: ${res.status}`)
    const data = await res.json()
    artists.push(...data.artists.items)
    url = data.artists.next
  }
  return artists
}

async function getArtistAlbums(artistId, since) {
  const token = await getValidToken()
  const res = await fetch(
    `${SPOTIFY_API}/artists/${artistId}/albums?include_groups=album,single&limit=20&market=from_token`,
    { headers: { Authorization: `Bearer ${token}` } }
  )
  if (res.status === 429) throw Object.assign(new Error('Rate limited'), { status: 429 })
  if (!res.ok) throw new Error(`Artist albums request failed: ${res.status}`)
  const data = await res.json()
  return data.items
    .filter(item => item.release_date >= since)
    .map(item => ({
      id: item.id,
      title: item.name,
      type: item.album_type === 'single' && item.total_tracks > 2 ? 'ep' : item.album_type,
      releaseDate: item.release_date,
      spotifyUrl: item.external_urls.spotify,
      spotifyUri: item.uri,
      coverUrl: item.images[0]?.url || null,
    }))
}
```

Update `module.exports` at bottom of `src/spotify.js`:

```js
module.exports = { getAuthUrl, exchangeCode, getValidToken, _doRefresh, getFollowedArtists, getArtistAlbums }
```

- [ ] **Step 4: Run tests, expect pass**

```bash
npm test -- --reporter=verbose 2>&1 | grep -E "(✓|×|PASS|FAIL)"
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/spotify.js tests/spotify.test.js
git commit -m "feat: Spotify API methods for followed artists and albums"
```

---

## Task 5: Notifications Module

**Files:**
- Create: `src/notifications.js`
- Create: `tests/notifications.test.js`

- [ ] **Step 1: Write failing tests**

```js
// tests/notifications.test.js
beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }))
  vi.mock('web-push', () => ({
    default: {
      generateVAPIDKeys: vi.fn(() => ({ publicKey: 'pub_key', privateKey: 'priv_key' })),
      setVapidDetails: vi.fn(),
      sendNotification: vi.fn().mockResolvedValue({ statusCode: 201 }),
    },
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  delete process.env.DB_PATH
})

describe('initVapid', () => {
  it('generates and stores VAPID keys on first call', () => {
    const db = require('../src/db')
    const { initVapid } = require('../src/notifications')
    const pubKey = initVapid()
    expect(pubKey).toBe('pub_key')
    expect(db.getSetting('vapid_public_key')).toBe('pub_key')
    expect(db.getSetting('vapid_private_key')).toBe('priv_key')
  })

  it('reuses existing VAPID keys on subsequent calls', () => {
    const db = require('../src/db')
    const webpush = require('web-push')
    const { initVapid } = require('../src/notifications')
    db.setSetting('vapid_public_key', 'existing_pub')
    db.setSetting('vapid_private_key', 'existing_priv')
    const pubKey = initVapid()
    expect(pubKey).toBe('existing_pub')
    expect(webpush.generateVAPIDKeys).not.toHaveBeenCalled()
  })
})

describe('sendWebPush', () => {
  it('sends notification to all subscriptions', async () => {
    const db = require('../src/db')
    const webpush = require('web-push')
    const { sendWebPush } = require('../src/notifications')
    db.savePushSubscription({ endpoint: 'https://push.test/1', p256dh: 'key1', auth: 'auth1' })
    db.savePushSubscription({ endpoint: 'https://push.test/2', p256dh: 'key2', auth: 'auth2' })

    await sendWebPush({ artist_name: 'Artist', title: 'Album', type: 'album', release_date: '2024-01-01', spotify_uri: 'spotify:album:x', spotify_url: 'https://s' })

    expect(webpush.sendNotification).toHaveBeenCalledTimes(2)
  })

  it('deletes subscription on 410 response', async () => {
    const db = require('../src/db')
    const webpush = require('web-push')
    const { sendWebPush } = require('../src/notifications')
    db.savePushSubscription({ endpoint: 'https://push.test/gone', p256dh: 'k', auth: 'a' })

    const err = new Error('Gone')
    err.statusCode = 410
    webpush.sendNotification.mockRejectedValueOnce(err)

    await sendWebPush({ artist_name: 'A', title: 'T', type: 'single', release_date: '2024-01-01', spotify_uri: 'spotify:album:x', spotify_url: 'https://s' })

    expect(db.getPushSubscriptions()).toHaveLength(0)
  })
})

describe('sendNtfy', () => {
  it('posts to ntfy when URL and topic configured', async () => {
    const db = require('../src/db')
    const { sendNtfy } = require('../src/notifications')
    db.setSetting('ntfy_url', 'http://ntfy.example')
    db.setSetting('ntfy_topic', 'mytopic')

    await sendNtfy({ artist_name: 'Artist', title: 'New EP', type: 'ep', release_date: '2024-01-01', spotify_url: 'https://s/album/x' })

    expect(fetch).toHaveBeenCalledWith(
      'http://ntfy.example/mytopic',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('skips ntfy when not configured', async () => {
    const { sendNtfy } = require('../src/notifications')
    await sendNtfy({ artist_name: 'A', title: 'T', type: 'album', release_date: '2024-01-01', spotify_url: 'https://s' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run test, expect failure**

```bash
npm test -- --reporter=verbose 2>&1 | head -20
```

Expected: `Cannot find module '../src/notifications'`

- [ ] **Step 3: Implement src/notifications.js**

```js
// src/notifications.js
const webpush = require('web-push')
const db = require('./db')

function initVapid() {
  let publicKey = db.getSetting('vapid_public_key')
  let privateKey = db.getSetting('vapid_private_key')
  if (!publicKey || !privateKey) {
    const keys = webpush.generateVAPIDKeys()
    publicKey = keys.publicKey
    privateKey = keys.privateKey
    db.setSetting('vapid_public_key', publicKey)
    db.setSetting('vapid_private_key', privateKey)
  }
  webpush.setVapidDetails('mailto:spotinews@local', publicKey, privateKey)
  return publicKey
}

async function sendWebPush(release) {
  const subscriptions = db.getPushSubscriptions()
  const payload = JSON.stringify({
    title: `${release.artist_name} — ${release.title}`,
    body: `${release.type.toUpperCase()} · ${release.release_date}`,
    spotifyUri: release.spotify_uri,
    spotifyUrl: release.spotify_url,
  })
  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload
      )
    } catch (err) {
      if (err.statusCode === 410) {
        db.deletePushSubscription(sub.endpoint)
      } else {
        console.error('[notifications] Web push error:', err.message)
      }
    }
  }
}

async function sendNtfy(release) {
  const ntfyUrl = db.getSetting('ntfy_url') || process.env.NTFY_URL
  const ntfyTopic = db.getSetting('ntfy_topic') || process.env.NTFY_TOPIC
  if (!ntfyUrl || !ntfyTopic) return
  try {
    await fetch(`${ntfyUrl}/${ntfyTopic}`, {
      method: 'POST',
      headers: {
        Title: `${release.artist_name} released ${release.title}`,
        Tags: 'musical_note',
        Click: release.spotify_url,
        'Content-Type': 'text/plain',
      },
      body: release.type.toUpperCase(),
    })
  } catch (err) {
    console.error('[notifications] ntfy error:', err.message)
  }
}

module.exports = { initVapid, sendWebPush, sendNtfy }
```

- [ ] **Step 4: Run tests, expect pass**

```bash
npm test -- --reporter=verbose 2>&1 | grep -E "(✓|×|notifications)"
```

- [ ] **Step 5: Commit**

```bash
git add src/notifications.js tests/notifications.test.js
git commit -m "feat: notifications module (web-push + ntfy)"
```

---

## Task 6: Sync Job

**Files:**
- Create: `src/sync.js`
- Create: `tests/sync.test.js`

- [ ] **Step 1: Write failing tests**

```js
// tests/sync.test.js
beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  vi.mock('../src/spotify', () => ({
    getFollowedArtists: vi.fn(),
    getArtistAlbums: vi.fn(),
  }))
  vi.mock('../src/notifications', () => ({
    sendWebPush: vi.fn().mockResolvedValue(undefined),
    sendNtfy: vi.fn().mockResolvedValue(undefined),
  }))
})

afterEach(() => {
  vi.clearAllMocks()
  delete process.env.DB_PATH
})

describe('getLookbackDate', () => {
  it('returns 3 months ago when last_checked is null', () => {
    const { getLookbackDate } = require('../src/sync')
    const result = getLookbackDate()
    const threeMonthsAgo = new Date()
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
    expect(result).toBe(threeMonthsAgo.toISOString().split('T')[0])
  })

  it('returns ISO date of last_checked when set', () => {
    const db = require('../src/db')
    const { getLookbackDate } = require('../src/sync')
    const ts = new Date('2024-02-15').getTime()
    db.setSetting('last_checked', String(ts))
    expect(getLookbackDate()).toBe('2024-02-15')
  })
})

describe('runSync', () => {
  it('inserts new releases and sends notifications', async () => {
    const spotify = require('../src/spotify')
    const notifications = require('../src/notifications')
    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'Artist One' }])
    spotify.getArtistAlbums.mockResolvedValue([{
      id: 'alb1', title: 'New Album', type: 'album', releaseDate: '2024-03-01',
      spotifyUrl: 'https://open.spotify.com/album/alb1', spotifyUri: 'spotify:album:alb1', coverUrl: null,
    }])

    await runSync()

    expect(db.getReleases()).toHaveLength(1)
    expect(notifications.sendWebPush).toHaveBeenCalledTimes(1)
    expect(notifications.sendNtfy).toHaveBeenCalledTimes(1)
    expect(db.getReleases()[0].notified_at).not.toBeNull()
  })

  it('aborts on Spotify 429 rate limit', async () => {
    const spotify = require('../src/spotify')
    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([{ id: 'a1', name: 'A' }, { id: 'a2', name: 'B' }])
    spotify.getArtistAlbums
      .mockRejectedValueOnce(Object.assign(new Error('Rate limited'), { status: 429 }))

    await runSync()

    expect(spotify.getArtistAlbums).toHaveBeenCalledTimes(1)
  })

  it('updates last_checked after successful sync', async () => {
    const spotify = require('../src/spotify')
    const db = require('../src/db')
    const { runSync } = require('../src/sync')

    db.saveTokens({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600000 })
    spotify.getFollowedArtists.mockResolvedValue([])

    const before = Date.now()
    await runSync()
    const after = Date.now()

    const lastChecked = parseInt(db.getSetting('last_checked'))
    expect(lastChecked).toBeGreaterThanOrEqual(before)
    expect(lastChecked).toBeLessThanOrEqual(after)
  })

  it('does not crash when getFollowedArtists fails', async () => {
    const spotify = require('../src/spotify')
    const { runSync } = require('../src/sync')
    spotify.getFollowedArtists.mockRejectedValue(new Error('Network error'))
    await expect(runSync()).resolves.not.toThrow()
  })
})
```

- [ ] **Step 2: Run test, expect failure**

```bash
npm test -- --reporter=verbose 2>&1 | head -20
```

Expected: `Cannot find module '../src/sync'`

- [ ] **Step 3: Implement src/sync.js**

```js
// src/sync.js
const db = require('./db')
const { getFollowedArtists, getArtistAlbums } = require('./spotify')
const { sendWebPush, sendNtfy } = require('./notifications')

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function getLookbackDate() {
  const lastChecked = db.getSetting('last_checked')
  if (lastChecked) {
    return new Date(parseInt(lastChecked)).toISOString().split('T')[0]
  }
  const d = new Date()
  d.setMonth(d.getMonth() - 3)
  return d.toISOString().split('T')[0]
}

async function runSync() {
  console.log('[sync] Starting...')
  let artists
  try {
    artists = await getFollowedArtists()
  } catch (err) {
    console.error('[sync] Failed to fetch followed artists:', err.message)
    return
  }
  console.log(`[sync] ${artists.length} followed artists`)

  const since = getLookbackDate()

  for (const artist of artists) {
    try {
      const albums = await getArtistAlbums(artist.id, since)
      for (const album of albums) {
        db.insertRelease({ ...album, artistId: artist.id, artistName: artist.name })
      }
    } catch (err) {
      if (err.status === 429) {
        console.error('[sync] Rate limited, aborting run')
        return
      }
      console.error(`[sync] Error for ${artist.name}:`, err.message)
    }
    await sleep(100)
  }

  const unnotified = db.getUnnotifiedReleases()
  console.log(`[sync] Notifying ${unnotified.length} new releases`)

  for (const release of unnotified) {
    await sendWebPush(release)
    await sendNtfy(release)
    db.markNotified(release.id)
  }

  db.setSetting('last_checked', String(Date.now()))
  console.log('[sync] Done')
}

module.exports = { runSync, getLookbackDate }
```

- [ ] **Step 4: Run tests, expect pass**

```bash
npm test -- --reporter=verbose 2>&1 | grep -E "(✓|×|sync)"
```

- [ ] **Step 5: Commit**

```bash
git add src/sync.js tests/sync.test.js
git commit -m "feat: daily sync job"
```

---

## Task 7: Scheduler + Express Server

**Files:**
- Create: `src/scheduler.js`
- Create: `src/server.js`
- Create: `tests/server.test.js`

- [ ] **Step 1: Create src/scheduler.js**

```js
// src/scheduler.js
const cron = require('node-cron')
const { runSync } = require('./sync')

function startScheduler() {
  const schedule = process.env.CRON_SCHEDULE || '0 8 * * *'
  console.log(`[scheduler] Running on cron: ${schedule}`)
  cron.schedule(schedule, () => {
    runSync().catch(err => console.error('[scheduler] Sync error:', err.message))
  })
}

module.exports = { startScheduler }
```

- [ ] **Step 2: Write failing server tests**

```js
// tests/server.test.js
const request = require('supertest')

beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  process.env.SPOTIFY_CLIENT_ID = 'cid'
  process.env.SPOTIFY_CLIENT_SECRET = 'csec'
  vi.mock('../src/scheduler', () => ({ startScheduler: vi.fn() }))
  vi.mock('../src/notifications', () => ({ initVapid: vi.fn(() => 'pub_key'), sendWebPush: vi.fn(), sendNtfy: vi.fn() }))
  vi.mock('../src/sync', () => ({ runSync: vi.fn().mockResolvedValue(undefined) }))
})

afterEach(() => {
  vi.clearAllMocks()
  delete process.env.DB_PATH
  delete process.env.SPOTIFY_CLIENT_ID
  delete process.env.SPOTIFY_CLIENT_SECRET
})

describe('GET /api/status', () => {
  it('returns authenticated false when no tokens', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/status')
    expect(res.status).toBe(200)
    expect(res.body.authenticated).toBe(false)
  })

  it('returns authenticated true when tokens exist', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.saveTokens({ accessToken: 'a', refreshToken: 'r', expiresAt: 9999999999 })
    const res = await request(app).get('/api/status')
    expect(res.body.authenticated).toBe(true)
  })
})

describe('GET /api/releases', () => {
  it('returns empty array when no releases', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/releases')
    expect(res.status).toBe(200)
    expect(res.body).toEqual([])
  })
})

describe('POST /api/sync', () => {
  it('returns 202 and starts sync', async () => {
    const app = require('../src/server')
    const res = await request(app).post('/api/sync')
    expect(res.status).toBe(202)
  })
})

describe('POST /api/push-subscribe', () => {
  it('stores subscription and returns 201', async () => {
    const app = require('../src/server')
    const res = await request(app)
      .post('/api/push-subscribe')
      .send({ endpoint: 'https://push.test/sub', keys: { p256dh: 'key', auth: 'auth' } })
    expect(res.status).toBe(201)
  })

  it('returns 400 when keys missing', async () => {
    const app = require('../src/server')
    const res = await request(app).post('/api/push-subscribe').send({ endpoint: 'https://push.test/sub' })
    expect(res.status).toBe(400)
  })
})

describe('DELETE /api/push-subscribe', () => {
  it('removes subscription', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.savePushSubscription({ endpoint: 'https://push.test/del', p256dh: 'k', auth: 'a' })
    const res = await request(app).delete('/api/push-subscribe').send({ endpoint: 'https://push.test/del' })
    expect(res.status).toBe(200)
    expect(db.getPushSubscriptions()).toHaveLength(0)
  })
})

describe('GET /api/vapid-public-key', () => {
  it('returns public key', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.setSetting('vapid_public_key', 'test_pub_key')
    const res = await request(app).get('/api/vapid-public-key')
    expect(res.body.publicKey).toBe('test_pub_key')
  })
})

describe('GET /api/settings', () => {
  it('returns settings object', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/api/settings')
    expect(res.status).toBe(200)
    expect(res.body).toHaveProperty('ntfyUrl')
    expect(res.body).toHaveProperty('ntfyTopic')
  })
})

describe('POST /api/settings', () => {
  it('saves ntfy config', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    await request(app).post('/api/settings').send({ ntfyUrl: 'http://ntfy.local', ntfyTopic: 'test' })
    expect(db.getSetting('ntfy_url')).toBe('http://ntfy.local')
    expect(db.getSetting('ntfy_topic')).toBe('test')
  })
})

describe('DELETE /api/auth', () => {
  it('clears tokens', async () => {
    const db = require('../src/db')
    const app = require('../src/server')
    db.saveTokens({ accessToken: 'a', refreshToken: 'r', expiresAt: 9999999 })
    await request(app).delete('/api/auth')
    expect(db.getTokens()).toBeUndefined()
  })
})

describe('GET /auth/login', () => {
  it('redirects to Spotify', async () => {
    const app = require('../src/server')
    const res = await request(app).get('/auth/login')
    expect(res.status).toBe(302)
    expect(res.headers.location).toContain('accounts.spotify.com/authorize')
  })
})
```

- [ ] **Step 3: Run test, expect failure**

```bash
npm test -- --reporter=verbose 2>&1 | head -20
```

Expected: `Cannot find module '../src/server'`

- [ ] **Step 4: Implement src/server.js**

```js
// src/server.js
const express = require('express')
const path = require('path')
const db = require('./db')
const spotify = require('./spotify')
const { initVapid } = require('./notifications')
const { startScheduler } = require('./scheduler')
const { runSync } = require('./sync')

const app = express()
app.use(express.json())

const PORT = process.env.PORT || 3000
const HOST = process.env.HOST || '0.0.0.0'

function getRedirectUri(req) {
  if (process.env.REDIRECT_URI) return process.env.REDIRECT_URI
  const proto = req?.headers?.['x-forwarded-proto'] || 'http'
  const host = req?.headers?.host || `localhost:${PORT}`
  return `${proto}://${host}/auth/callback`
}

const oauthStates = new Set()

app.get('/auth/login', (req, res) => {
  const { url, state } = spotify.getAuthUrl(getRedirectUri(req))
  oauthStates.add(state)
  res.redirect(url)
})

app.get('/auth/callback', async (req, res) => {
  const { code, state, error } = req.query
  if (error) return res.redirect('/?auth_error=true')
  if (!oauthStates.has(state)) return res.status(400).send('Invalid OAuth state')
  oauthStates.delete(state)
  try {
    await spotify.exchangeCode(code, getRedirectUri(req))
    res.redirect('/')
  } catch (err) {
    console.error('[server] OAuth callback error:', err.message)
    res.redirect('/?auth_error=true')
  }
})

app.get('/api/status', (req, res) => {
  const tokens = db.getTokens()
  res.json({ authenticated: !!tokens, lastChecked: db.getSetting('last_checked') })
})

app.get('/api/releases', (req, res) => {
  res.json(db.getReleases())
})

app.post('/api/sync', (req, res) => {
  runSync().catch(err => console.error('[server] Manual sync error:', err.message))
  res.status(202).json({ message: 'Sync started' })
})

app.get('/api/vapid-public-key', (req, res) => {
  res.json({ publicKey: db.getSetting('vapid_public_key') })
})

app.post('/api/push-subscribe', (req, res) => {
  const { endpoint, keys } = req.body
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    return res.status(400).json({ error: 'endpoint and keys (p256dh, auth) required' })
  }
  db.savePushSubscription({ endpoint, p256dh: keys.p256dh, auth: keys.auth })
  res.status(201).json({ message: 'Subscribed' })
})

app.delete('/api/push-subscribe', (req, res) => {
  const { endpoint } = req.body
  if (!endpoint) return res.status(400).json({ error: 'endpoint required' })
  db.deletePushSubscription(endpoint)
  res.json({ message: 'Unsubscribed' })
})

app.get('/api/settings', (req, res) => {
  res.json({
    ntfyUrl: db.getSetting('ntfy_url') || process.env.NTFY_URL || '',
    ntfyTopic: db.getSetting('ntfy_topic') || process.env.NTFY_TOPIC || '',
    vapidPublicKey: db.getSetting('vapid_public_key') || '',
    lastChecked: db.getSetting('last_checked'),
  })
})

app.post('/api/settings', (req, res) => {
  const { ntfyUrl, ntfyTopic } = req.body
  if (ntfyUrl !== undefined) db.setSetting('ntfy_url', ntfyUrl)
  if (ntfyTopic !== undefined) db.setSetting('ntfy_topic', ntfyTopic)
  res.json({ message: 'Settings saved' })
})

app.delete('/api/auth', (req, res) => {
  db.clearTokens()
  res.json({ message: 'Disconnected' })
})

const DIST_DIR = path.join(__dirname, '../dist')
app.use(express.static(DIST_DIR))
app.get('*', (req, res) => {
  const indexPath = path.join(DIST_DIR, 'index.html')
  res.sendFile(indexPath, err => {
    if (err) res.status(404).send('Not found')
  })
})

if (require.main === module) {
  initVapid()
  startScheduler()
  app.listen(PORT, HOST, () => {
    console.log(`[server] SpotiNews listening on http://${HOST}:${PORT}`)
    console.log(`[server] Register Spotify redirect URI: http://<your-pi-ip>:${PORT}/auth/callback`)
  })
}

module.exports = app
```

- [ ] **Step 5: Run all tests, expect pass**

```bash
npm test -- --reporter=verbose
```

Expected: all tests pass across all test files.

- [ ] **Step 6: Commit**

```bash
git add src/server.js src/scheduler.js tests/server.test.js
git commit -m "feat: Express server with all API routes and OAuth"
```

---

## Task 8: Vite Config + MUI Theme

**Files:**
- Create: `client/src/theme.js`

The `vite.config.mjs` was already created in Task 1. This task verifies it works and adds the theme.

- [ ] **Step 1: Create client/src/theme.js**

```js
// client/src/theme.js
import { createTheme } from '@mui/material/styles'

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#6650A4' },
    secondary: { main: '#CCC2DC' },
    background: { default: '#1C1B1F', paper: '#2B2930' },
    text: { primary: '#E6E1E5', secondary: '#CAC4D0' },
    success: { main: '#6FD08C' },
    error: { main: '#F2B8B5' },
  },
  shape: { borderRadius: 16 },
  typography: {
    fontFamily: '"Roboto", "Google Sans", sans-serif',
    h6: { fontWeight: 700 },
  },
  components: {
    MuiCard: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiAppBar: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiButton: { styleOverrides: { root: { borderRadius: 50, textTransform: 'none', fontWeight: 600 } } },
  },
})

export default theme
```

- [ ] **Step 2: Verify Vite build works**

First create a minimal `client/src/main.jsx` placeholder to allow build:

```jsx
// client/src/main.jsx (temporary placeholder)
import React from 'react'
import ReactDOM from 'react-dom/client'
ReactDOM.createRoot(document.getElementById('root')).render(<div>SpotiNews</div>)
```

```bash
npm run build 2>&1 | tail -20
```

Expected: `dist/` created, no errors.

- [ ] **Step 3: Commit**

```bash
git add client/src/theme.js client/src/main.jsx
git commit -m "feat: Vite build config and MUI3 dark theme"
```

---

## Task 9: App Shell

**Files:**
- Modify: `client/src/main.jsx`
- Create: `client/src/App.jsx`

- [ ] **Step 1: Create client/src/App.jsx**

```jsx
// client/src/App.jsx
import { useState, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { ThemeProvider, CssBaseline } from '@mui/material'
import theme from './theme'
import Feed from './pages/Feed'
import Settings from './pages/Settings'
import Login from './pages/Login'

export default function App() {
  const [status, setStatus] = useState(null)

  useEffect(() => {
    fetch('/api/status')
      .then(r => r.json())
      .then(setStatus)
      .catch(() => setStatus({ authenticated: false }))
  }, [])

  if (!status) return null

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login onAuth={() => setStatus({ authenticated: true })} />} />
          <Route path="/settings" element={status.authenticated ? <Settings /> : <Navigate to="/login" replace />} />
          <Route path="/" element={status.authenticated ? <Feed /> : <Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  )
}
```

- [ ] **Step 2: Update client/src/main.jsx**

```jsx
// client/src/main.jsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(err => {
      console.warn('SW registration failed:', err)
    })
  })
}
```

- [ ] **Step 3: Verify build still works (pages don't exist yet — create stubs)**

```jsx
// client/src/pages/Login.jsx
export default function Login() { return <div>Login</div> }
```
```jsx
// client/src/pages/Feed.jsx
export default function Feed() { return <div>Feed</div> }
```
```jsx
// client/src/pages/Settings.jsx
export default function Settings() { return <div>Settings</div> }
```
```jsx
// client/src/components/ReleaseCard.jsx
export default function ReleaseCard() { return null }
```

```bash
npm run build 2>&1 | tail -10
```

Expected: build succeeds.

- [ ] **Step 4: Commit**

```bash
git add client/src/main.jsx client/src/App.jsx client/src/pages/ client/src/components/
git commit -m "feat: React app shell with routing and auth guard"
```

---

## Task 10: Login Page

**Files:**
- Modify: `client/src/pages/Login.jsx`

- [ ] **Step 1: Implement Login.jsx**

```jsx
// client/src/pages/Login.jsx
import { Box, Button, Typography, Alert } from '@mui/material'
import MusicNoteIcon from '@mui/icons-material/MusicNote'
import { useSearchParams } from 'react-router-dom'

export default function Login() {
  const [params] = useSearchParams()
  const authError = params.get('auth_error')

  return (
    <Box sx={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', minHeight: '100vh', gap: 3, p: 3,
    }}>
      <MusicNoteIcon sx={{ fontSize: 72, color: 'primary.main' }} />
      <Typography variant="h4" fontWeight="bold">SpotiNews</Typography>
      <Typography variant="body1" color="text.secondary" textAlign="center" maxWidth={320}>
        Your personal Spotify release tracker. Never miss a drop from artists you follow.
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
        sx={{ px: 5, py: 1.5 }}
      >
        Connect Spotify
      </Button>
    </Box>
  )
}
```

- [ ] **Step 2: Build and verify**

```bash
npm run build 2>&1 | tail -5
```

Expected: build succeeds, no errors.

- [ ] **Step 3: Commit**

```bash
git add client/src/pages/Login.jsx
git commit -m "feat: login page with Spotify connect"
```

---

## Task 11: ReleaseCard Component

**Files:**
- Modify: `client/src/components/ReleaseCard.jsx`

- [ ] **Step 1: Implement ReleaseCard.jsx**

```jsx
// client/src/components/ReleaseCard.jsx
import { Card, CardContent, CardMedia, Typography, Chip, Box, useTheme, useMediaQuery } from '@mui/material'
import AlbumIcon from '@mui/icons-material/Album'
import { formatDistanceToNow, parseISO } from 'date-fns'

const TYPE_COLORS = { album: '#6650A4', single: '#B5838D', ep: '#4ECDC4' }
const TYPE_BG = { album: '#2D2640', single: '#3D2830', ep: '#1E3535' }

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
          sx={{ width: imgSize, height: imgSize, borderRadius: 2, flexShrink: 0 }}
        />
      ) : (
        <Box sx={{
          width: imgSize, height: imgSize, borderRadius: 2,
          bgcolor: TYPE_BG[release.type] || 'background.paper',
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          <AlbumIcon sx={{ color: TYPE_COLORS[release.type] || 'text.secondary', fontSize: imgSize * 0.5 }} />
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
              bgcolor: TYPE_COLORS[release.type] || '#666',
              color: '#fff', height: 18, fontSize: '0.6rem', borderRadius: 1,
              '& .MuiChip-label': { px: 0.75 },
            }}
          />
          <Typography variant="caption" color="text.secondary">{relativeDate}</Typography>
        </Box>
      </CardContent>
    </Card>
  )
}
```

- [ ] **Step 2: Build and verify**

```bash
npm run build 2>&1 | tail -5
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ReleaseCard.jsx
git commit -m "feat: ReleaseCard component with cover art, type chip, relative date"
```

---

## Task 12: Feed Page

**Files:**
- Modify: `client/src/pages/Feed.jsx`

- [ ] **Step 1: Implement Feed.jsx**

```jsx
// client/src/pages/Feed.jsx
import { useState, useEffect, useCallback } from 'react'
import {
  Box, Typography, Grid, CircularProgress, Button,
  AppBar, Toolbar, IconButton, Snackbar, Alert,
} from '@mui/material'
import SettingsIcon from '@mui/icons-material/Settings'
import SyncIcon from '@mui/icons-material/Sync'
import MusicNoteIcon from '@mui/icons-material/MusicNote'
import { useNavigate } from 'react-router-dom'
import ReleaseCard from '../components/ReleaseCard'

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
        <CircularProgress />
      </Box>
    )
  }

  const groups = groupReleases(releases)

  return (
    <Box sx={{ pb: 4, minHeight: '100vh' }}>
      <AppBar position="sticky" color="default" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
        <Toolbar>
          <MusicNoteIcon sx={{ color: 'primary.main', mr: 1 }} />
          <Typography variant="h6" sx={{ flex: 1 }}>SpotiNews</Typography>
          <IconButton onClick={handleSync} disabled={syncing} title="Sync now">
            <SyncIcon sx={{ animation: syncing ? 'spin 1s linear infinite' : 'none' }} />
          </IconButton>
          <IconButton onClick={() => navigate('/settings')} title="Settings">
            <SettingsIcon />
          </IconButton>
        </Toolbar>
      </AppBar>

      <style>{`@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }`}</style>

      {releases.length === 0 ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '70vh', gap: 2 }}>
          <MusicNoteIcon sx={{ fontSize: 64, color: 'text.disabled' }} />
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

- [ ] **Step 2: Build and verify**

```bash
npm run build 2>&1 | tail -5
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pages/Feed.jsx
git commit -m "feat: Feed page with timeline groups and responsive grid"
```

---

## Task 13: Settings Page

**Files:**
- Modify: `client/src/pages/Settings.jsx`

- [ ] **Step 1: Implement Settings.jsx**

```jsx
// client/src/pages/Settings.jsx
import { useState, useEffect } from 'react'
import {
  Box, Typography, TextField, Button, AppBar, Toolbar, IconButton,
  Divider, Alert, CircularProgress, Snackbar,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { useNavigate } from 'react-router-dom'

export default function Settings() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [ntfyUrl, setNtfyUrl] = useState('')
  const [ntfyTopic, setNtfyTopic] = useState('')
  const [pushStatus, setPushStatus] = useState('checking') // checking | subscribed | not_subscribed | unsupported
  const [lastChecked, setLastChecked] = useState(null)
  const [toast, setToast] = useState(null)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then(data => {
      setNtfyUrl(data.ntfyUrl || '')
      setNtfyTopic(data.ntfyTopic || '')
      setLastChecked(data.lastChecked)
      setLoading(false)
    })
    checkPushStatus()
  }, [])

  const checkPushStatus = async () => {
    if (!('PushManager' in window)) { setPushStatus('unsupported'); return }
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      setPushStatus(sub ? 'subscribed' : 'not_subscribed')
    } catch {
      setPushStatus('unsupported')
    }
  }

  const showToast = (severity, message) => {
    setToast({ severity, message })
  }

  const handleSaveNtfy = async () => {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ntfyUrl, ntfyTopic }),
    })
    showToast('success', 'ntfy settings saved')
  }

  const handleSubscribePush = async () => {
    try {
      const { publicKey } = await fetch('/api/vapid-public-key').then(r => r.json())
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      })
      await fetch('/api/push-subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      })
      setPushStatus('subscribed')
      showToast('success', 'Push notifications enabled for this device')
    } catch (err) {
      showToast('error', `Failed to subscribe: ${err.message}`)
    }
  }

  const handleUnsubscribePush = async () => {
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        await fetch('/api/push-subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        })
        await sub.unsubscribe()
      }
      setPushStatus('not_subscribed')
      showToast('info', 'Unsubscribed from push notifications')
    } catch (err) {
      showToast('error', `Failed to unsubscribe: ${err.message}`)
    }
  }

  const handleDisconnect = async () => {
    await fetch('/api/auth', { method: 'DELETE' })
    window.location.href = '/login'
  }

  const handleSync = async () => {
    setSyncing(true)
    await fetch('/api/sync', { method: 'POST' })
    showToast('info', 'Sync started in background')
    setTimeout(() => setSyncing(false), 3000)
  }

  if (loading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}><CircularProgress /></Box>
  }

  return (
    <Box sx={{ pb: 6 }}>
      <AppBar position="sticky" color="default" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
        <Toolbar>
          <IconButton edge="start" onClick={() => navigate('/')}><ArrowBackIcon /></IconButton>
          <Typography variant="h6" sx={{ ml: 1 }}>Settings</Typography>
        </Toolbar>
      </AppBar>

      <Box sx={{ maxWidth: 600, mx: 'auto', px: { xs: 2, sm: 3 }, mt: 3, display: 'flex', flexDirection: 'column', gap: 4 }}>

        {/* Spotify */}
        <Box>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>Spotify Account</Typography>
          <Button variant="outlined" color="error" onClick={handleDisconnect}>Disconnect Spotify</Button>
        </Box>

        <Divider />

        {/* ntfy */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold">ntfy Notifications</Typography>
          <Typography variant="body2" color="text.secondary">
            Point to your self-hosted ntfy instance. Subscribe to the topic in the ntfy iOS app.
          </Typography>
          <TextField
            label="ntfy URL" value={ntfyUrl} onChange={e => setNtfyUrl(e.target.value)}
            placeholder="http://192.168.1.x:8080" fullWidth size="small"
          />
          <TextField
            label="ntfy Topic" value={ntfyTopic} onChange={e => setNtfyTopic(e.target.value)}
            placeholder="spotinews" fullWidth size="small"
          />
          <Button variant="contained" onClick={handleSaveNtfy} sx={{ alignSelf: 'flex-start' }}>Save</Button>
        </Box>

        <Divider />

        {/* Web Push */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography variant="subtitle1" fontWeight="bold">Push Notifications (PWA)</Typography>
          <Typography variant="body2" color="text.secondary">
            Receive native push notifications in this browser or installed PWA. On iPhone, add SpotiNews to your Home Screen first (iOS 16.4+).
          </Typography>
          {pushStatus === 'checking' && <CircularProgress size={20} />}
          {pushStatus === 'unsupported' && (
            <Alert severity="warning">Push notifications not supported in this browser.</Alert>
          )}
          {pushStatus === 'not_subscribed' && (
            <Button variant="contained" onClick={handleSubscribePush} sx={{ alignSelf: 'flex-start' }}>
              Subscribe this device
            </Button>
          )}
          {pushStatus === 'subscribed' && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Alert severity="success" sx={{ width: 'fit-content' }}>This device is subscribed.</Alert>
              <Button variant="outlined" onClick={handleUnsubscribePush} sx={{ alignSelf: 'flex-start' }}>Unsubscribe</Button>
            </Box>
          )}
        </Box>

        <Divider />

        {/* Manual Sync */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography variant="subtitle1" fontWeight="bold">Sync</Typography>
          {lastChecked && (
            <Typography variant="body2" color="text.secondary">
              Last synced: {new Date(parseInt(lastChecked)).toLocaleString()}
            </Typography>
          )}
          <Button variant="outlined" onClick={handleSync} disabled={syncing} sx={{ alignSelf: 'flex-start' }}>
            {syncing ? 'Syncing...' : 'Sync now'}
          </Button>
        </Box>

      </Box>

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast(null)}>
        <Alert severity={toast?.severity} onClose={() => setToast(null)}>{toast?.message}</Alert>
      </Snackbar>
    </Box>
  )
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)))
}
```

- [ ] **Step 2: Build and verify**

```bash
npm run build 2>&1 | tail -5
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pages/Settings.jsx
git commit -m "feat: settings page with ntfy config and push subscription"
```

---

## Task 14: Service Worker

**Files:**
- Create: `client/src/sw.js`

- [ ] **Step 1: Create client/src/sw.js**

```js
// client/src/sw.js
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching'

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST || [])

self.addEventListener('push', event => {
  let data = {}
  try { data = event.data?.json() ?? {} } catch { data = { title: 'SpotiNews', body: '' } }

  event.waitUntil(
    self.registration.showNotification(data.title || 'SpotiNews', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.spotifyUri || 'spotinews',
      renotify: true,
      data: {
        spotifyUri: data.spotifyUri,
        spotifyUrl: data.spotifyUrl,
      },
    })
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const uri = event.notification.data?.spotifyUri
  const url = event.notification.data?.spotifyUrl
  if (!uri && !url) return

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      // Try to focus existing window
      for (const client of clientList) {
        if ('focus' in client) return client.focus()
      }
      // Otherwise open Spotify URI (falls back to web URL after 600ms via the app)
      return clients.openWindow(uri || url)
    })
  )
})
```

- [ ] **Step 2: Build and verify sw.js is compiled**

```bash
npm run build 2>&1 | tail -10
```

Expected: build succeeds. Check that `dist/sw.js` exists:

```bash
ls dist/sw.js
```

Expected: file exists.

- [ ] **Step 3: Commit**

```bash
git add client/src/sw.js
git commit -m "feat: service worker with push handler and precaching"
```

---

## Task 15: Docker Setup

**Files:**
- Create: `Dockerfile`
- Create: `docker-compose.yml`
- Create: `.dockerignore`

- [ ] **Step 1: Create Dockerfile**

```dockerfile
# Dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY src/ ./src/
RUN mkdir -p data
EXPOSE 3000
CMD ["node", "src/server.js"]
```

- [ ] **Step 2: Create docker-compose.yml**

```yaml
# docker-compose.yml
services:
  app:
    build: .
    container_name: spotinews
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - ./data:/app/data
    environment:
      - SPOTIFY_CLIENT_ID=${SPOTIFY_CLIENT_ID}
      - SPOTIFY_CLIENT_SECRET=${SPOTIFY_CLIENT_SECRET}
      - NTFY_URL=${NTFY_URL:-}
      - NTFY_TOPIC=${NTFY_TOPIC:-spotinews}
      - PORT=3000
      - HOST=0.0.0.0
      - CRON_SCHEDULE=${CRON_SCHEDULE:-0 8 * * *}
      - REDIRECT_URI=${REDIRECT_URI:-}
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/api/status"]
      interval: 30s
      timeout: 5s
      retries: 3
```

- [ ] **Step 3: Create .dockerignore**

```
node_modules
dist
data
.env
*.db
.git
.gitignore
docs
tests
```

- [ ] **Step 4: Build Docker image locally**

```bash
docker build -t spotinews:latest .
```

Expected: build completes, two stages (builder + production), no errors.

- [ ] **Step 5: Smoke test the container**

```bash
docker run --rm -p 3001:3000 \
  -e SPOTIFY_CLIENT_ID=test \
  -e SPOTIFY_CLIENT_SECRET=test \
  spotinews:latest &
sleep 3
curl -s http://localhost:3001/api/status
kill %1
```

Expected: `{"authenticated":false,"lastChecked":null}` returned from the container.

- [ ] **Step 6: Commit**

```bash
git add Dockerfile docker-compose.yml .dockerignore
git commit -m "feat: Docker multi-stage build and compose config"
```

---

## Task 16: Final Wiring + README Instructions

**Files:**
- Create: `SETUP.md`

- [ ] **Step 1: Run full test suite**

```bash
npm test -- --reporter=verbose
```

Expected: all tests pass. Fix any failures before continuing.

- [ ] **Step 2: Run full build**

```bash
npm run build
```

Expected: `dist/` produced with `index.html`, `sw.js`, and hashed assets.

- [ ] **Step 3: Create SETUP.md with deployment instructions**

```markdown
# Deploying SpotiNews to Raspberry Pi

## 1. Create Spotify App

1. Go to https://developer.spotify.com/dashboard
2. Create a new app
3. Note the **Client ID** and **Client Secret**
4. Add redirect URI: `http://<your-pi-ip>:3000/auth/callback`

## 2. Configure Environment

Copy `.env.example` to `.env` and fill in:

```env
SPOTIFY_CLIENT_ID=your_id
SPOTIFY_CLIENT_SECRET=your_secret
NTFY_URL=http://192.168.1.x:8080   # your ntfy server IP
NTFY_TOPIC=spotinews
REDIRECT_URI=http://192.168.1.x:3000/auth/callback
```

## 3. Add PWA Icons

Place your icons at:
- `client/public/icons/icon-192.png` (192×192 PNG)
- `client/public/icons/icon-512.png` (512×512 PNG)

## 4. Deploy

```bash
docker-compose up -d
```

## 5. First-Time Setup

1. Open `http://<your-pi-ip>:3000` in browser
2. Click **Connect Spotify** and authorise
3. Open **Settings** → enter ntfy URL + topic → **Save**
4. Click **Subscribe this device** for push notifications
5. On iPhone: tap Share → **Add to Home Screen** for native push support

## 6. ntfy iOS App

Install the ntfy app from the App Store. Add your self-hosted server and subscribe to your topic (`spotinews` by default).
```

- [ ] **Step 4: Final commit**

```bash
git add SETUP.md
git commit -m "docs: deployment setup instructions"
```

---

## Self-Review Checklist

- [x] **Spotify OAuth**: `getAuthUrl` → `exchangeCode` → `getValidToken` with auto-refresh ✓
- [x] **Followed artists**: paginated `getFollowedArtists` ✓
- [x] **EP detection**: `album_type === 'single' && total_tracks > 2` → `type = 'ep'` ✓
- [x] **3-month lookback on first run**: `getLookbackDate()` ✓
- [x] **Daily cron job**: `node-cron` in `scheduler.js` ✓
- [x] **VAPID key generation**: `initVapid()` on server startup ✓
- [x] **Web Push**: `sendWebPush()` with stale subscription cleanup (410) ✓
- [x] **ntfy**: `sendNtfy()` non-fatal, skips if not configured ✓
- [x] **Timeline groups**: Today / This Week / This Month / Older ✓
- [x] **Responsive grid**: xs=12, md=6, lg=4 ✓
- [x] **PWA manifest + service worker**: `vite-plugin-pwa` with `injectManifest` ✓
- [x] **Push notification click**: opens `spotifyUri` ✓
- [x] **Settings page**: ntfy config, push subscribe/unsubscribe, manual sync, disconnect ✓
- [x] **Docker single container**: multi-stage build, volume for SQLite ✓
- [x] **DELETE /api/push-subscribe body**: `{ endpoint }` ✓
- [x] **Rate limit (429)**: abort sync run, retry next day ✓
- [x] **Token refresh failure**: clears tokens, frontend redirects to login ✓
