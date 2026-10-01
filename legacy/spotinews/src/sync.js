const db = require('./db')
const spotify = require('./spotify')
const notifications = require('./notifications')
const events = require('./events')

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

async function syncEvents(artists, preferredProvider = 'eventim') {
  const { lat, lon, radiusKm } = events.getConfiguredLocation()
  const artistNames = artists.map(a => a.name)

  // Eventim: always primary, no key or quota required
  const evResult = await events.fetchEventimEventsForArtists(artists, { lat, lon, radiusKm })
  const evEvents = evResult.events
  console.log(`[sync] Eventim: ${evEvents.length} events${evResult.hadError ? ' (errors encountered)' : ''}`)

  // TM/JB only run as fallback when explicitly enabled AND Eventim had errors
  const fallbackEnabled = db.getSetting('events_fallback_providers') === 'true'
  const shouldFallback = fallbackEnabled && evResult.hadError

  const [tmResult, jbResult] = await Promise.allSettled([
    shouldFallback && process.env.TICKETMASTER_API_KEY
      ? events.fetchNearbyEvents(lat, lon, radiusKm)
      : Promise.resolve([]),
    shouldFallback && process.env.JAMBASE_API_KEY
      ? events.fetchJambaseEventsForArtists(artists, { lat, lon, radiusKm })
      : Promise.resolve([]),
  ])

  let tmFiltered
  if (tmResult.status === 'fulfilled') {
    tmFiltered = events.filterByFollowedArtists(tmResult.value, artistNames)
  } else {
    console.error('[sync] Ticketmaster fetch failed:', tmResult.reason?.message ?? tmResult.reason)
    tmFiltered = []
  }

  let jbEvents
  if (jbResult.status === 'fulfilled') {
    jbEvents = jbResult.value
  } else {
    console.error('[sync] Jambase fetch failed:', jbResult.reason?.message ?? jbResult.reason)
    jbEvents = []
  }

  let ordered
  if (preferredProvider === 'eventim') {
    ordered = [...evEvents, ...tmFiltered, ...jbEvents]
  } else if (preferredProvider === 'jambase') {
    ordered = [...jbEvents, ...evEvents, ...tmFiltered]
  } else {
    ordered = [...tmFiltered, ...evEvents, ...jbEvents]
  }
  const deduped = events.deduplicateEvents(ordered)
  console.log(`[sync] ${deduped.length} events after dedup (EV: ${evEvents.length}, TM: ${tmFiltered.length}, JB: ${jbEvents.length})`)

  for (const event of deduped) {
    db.upsertEvent(event)
  }

  const unnotified = db.getUnnotifiedEvents()
  console.log(`[sync] Notifying ${unnotified.length} new events`)
  for (const event of unnotified) {
    await notifications.sendEventWebPush(event)
    await notifications.sendEventNtfy(event)
    db.markEventNotified(event.id)
  }
}

async function runReleaseSync() {
  console.log('[sync] Starting release sync...')
  let artists
  try {
    artists = await spotify.getFollowedArtists()
  } catch (err) {
    console.error('[sync] Failed to fetch followed artists:', err.message)
    return
  }
  console.log(`[sync] ${artists.length} followed artists`)

  const since = getLookbackDate()

  for (const artist of artists) {
    try {
      const albums = await spotify.getArtistAlbums(artist.id, since)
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
    await notifications.sendWebPush(release)
    await notifications.sendNtfy(release)
    db.markNotified(release.id)
  }

  db.setSetting('last_checked', String(Date.now()))
  console.log('[sync] Release sync done')
}

async function runEventsSync() {
  console.log('[sync] Starting events sync...')
  let artists
  try {
    artists = await spotify.getFollowedArtists()
  } catch (err) {
    console.error('[sync] Failed to fetch followed artists for events:', err.message)
    return
  }

  const preferredProvider = db.getSetting('metadata_provider') || 'eventim'
  await syncEvents(artists, preferredProvider)

  db.setSetting('last_events_sync', String(Date.now()))
  console.log('[sync] Events sync done')
}

async function runSync() {
  // Each sub-function fetches artists independently so they can run on separate schedules.
  // Combined run pays the Spotify API cost twice — acceptable trade-off.
  await runReleaseSync()
  await runEventsSync()
}

module.exports = { runSync, runReleaseSync, runEventsSync, getLookbackDate, syncEvents }
