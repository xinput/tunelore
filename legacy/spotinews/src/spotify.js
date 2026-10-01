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

module.exports = { getAuthUrl, exchangeCode, getValidToken, _doRefresh, getFollowedArtists, getArtistAlbums }
