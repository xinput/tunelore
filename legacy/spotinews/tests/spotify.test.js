beforeEach(() => {
  vi.resetModules()
  process.env.DB_PATH = ':memory:'
  process.env.SPOTIFY_CLIENT_ID = 'test_client_id'
  process.env.SPOTIFY_CLIENT_SECRET = 'test_secret'
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  try { require('../src/db')._closeDb() } catch (_) {}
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
