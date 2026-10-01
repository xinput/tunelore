const express = require('express')
const path = require('path')
const db = require('./db')
const spotify = require('./spotify')
const { initVapid, sendTestPush } = require('./notifications')
const scheduler = require('./scheduler')
const { runSync, runReleaseSync, runEventsSync } = require('./sync')
const { getJambaseRequestCount } = require('./events')

function groupEventsForDisplay(rawEvents) {
  const groups = new Map()
  for (const event of rawEvents) {
    const key = `${event.venue_name.toLowerCase()}|${event.datetime.slice(0, 10)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(event)
  }
  const result = []
  for (const group of groups.values()) {
    if (group.length === 1) {
      result.push(group[0])
    } else {
      const uniqueArtists = new Set(group.map(e => e.artist_name.toLowerCase()))
      if (uniqueArtists.size === 1) {
        // Same artist, multiple ticket-zone products — pick cleanest
        const clean = group.find(e => e.event_name === e.artist_name)
          || group.find(e => e.ticket_url)
          || group[0]
        result.push(clean)
      } else {
        const primary = group[0]
        const festivalName = group.find(e => e.event_name && e.event_name !== e.artist_name)?.event_name
          || primary.venue_name
        result.push({
          ...primary,
          id: `festival_${primary.venue_name}_${primary.datetime.slice(0, 10)}`.replace(/[^\w-]/g, '_'),
          is_festival: true,
          festival_name: festivalName,
          artist_name: group.map(e => e.artist_name).join(' · '),
          thumb_url: group.find(e => e.event_thumb_url)?.event_thumb_url || null,
          ticket_url: group.find(e => e.ticket_url)?.ticket_url || null,
        })
      }
    }
  }
  result.sort((a, b) => a.datetime.localeCompare(b.datetime))
  return result
}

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

app.post('/api/sync/releases', (req, res) => {
  runReleaseSync().catch(err => console.error('[server] Manual release sync error:', err.message))
  res.status(202).json({ message: 'Release sync started' })
})

app.post('/api/sync/events', (req, res) => {
  runEventsSync().catch(err => console.error('[server] Manual event sync error:', err.message))
  res.status(202).json({ message: 'Event sync started' })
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

app.post('/api/test-push', async (req, res) => {
  const sent = await sendTestPush()
  res.json({ sent })
})

app.delete('/api/push-subscribe', (req, res) => {
  const { endpoint } = req.body
  if (!endpoint) return res.status(400).json({ error: 'endpoint required' })
  db.deletePushSubscription(endpoint)
  res.json({ message: 'Unsubscribed' })
})

app.get('/api/events', (req, res) => {
  res.json(groupEventsForDisplay(db.getUpcomingEvents()))
})

app.get('/api/settings', (req, res) => {
  res.json({
    ntfyUrl: db.getSetting('ntfy_url') || process.env.NTFY_URL || '',
    ntfyTopic: db.getSetting('ntfy_topic') || process.env.NTFY_TOPIC || '',
    vapidPublicKey: db.getSetting('vapid_public_key') || '',
    lastChecked: db.getSetting('last_checked'),
    eventsLat: db.getSetting('events_lat') || process.env.EVENTS_LAT || '51.2217',
    eventsLon: db.getSetting('events_lon') || process.env.EVENTS_LON || '6.7762',
    eventsRadiusKm: db.getSetting('events_radius_km') || process.env.EVENTS_RADIUS_KM || '65',
    eventsSyncIntervalHours: Number(db.getSetting('events_sync_interval_hours') || 24),
    jambaseRequestCount: getJambaseRequestCount(),
    jambaseRequestLimit: 990,
    metadataProvider: db.getSetting('metadata_provider') || 'eventim',
    lastEventsSync: db.getSetting('last_events_sync'),
    fallbackProviders: db.getSetting('events_fallback_providers') === 'true',
  })
})

app.post('/api/settings', (req, res) => {
  const { ntfyUrl, ntfyTopic, eventsLat, eventsLon, eventsRadiusKm, eventsSyncIntervalHours, metadataProvider, fallbackProviders } = req.body
  if (ntfyUrl !== undefined) db.setSetting('ntfy_url', ntfyUrl)
  if (ntfyTopic !== undefined) db.setSetting('ntfy_topic', ntfyTopic)
  if (eventsLat !== undefined) db.setSetting('events_lat', eventsLat)
  if (eventsLon !== undefined) db.setSetting('events_lon', eventsLon)
  if (eventsRadiusKm !== undefined) db.setSetting('events_radius_km', eventsRadiusKm)
  if (eventsSyncIntervalHours !== undefined) {
    const valid = [6, 12, 24, 48, 72, 168]
    const hours = valid.includes(Number(eventsSyncIntervalHours)) ? Number(eventsSyncIntervalHours) : 24
    db.setSetting('events_sync_interval_hours', String(hours))
    scheduler.scheduleEventsCron(hours)
  }
  if (metadataProvider !== undefined) {
    if (['eventim', 'ticketmaster', 'jambase'].includes(metadataProvider)) {
      db.setSetting('metadata_provider', metadataProvider)
    }
  }
  if (fallbackProviders !== undefined) {
    db.setSetting('events_fallback_providers', fallbackProviders ? 'true' : 'false')
  }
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
  scheduler.startScheduler()
  scheduler.scheduleEventsCron(Number(db.getSetting('events_sync_interval_hours') || 24))
  app.listen(PORT, HOST, () => {
    console.log(`[server] SpotiNews listening on http://${HOST}:${PORT}`)
    console.log(`[server] Register Spotify redirect URI: http://<your-pi-ip>:${PORT}/auth/callback`)
  })
}

module.exports = app
