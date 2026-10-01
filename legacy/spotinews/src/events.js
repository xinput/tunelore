const db = require('./db')

const TICKETMASTER_API = 'https://app.ticketmaster.com/discovery/v2/events.json'

function pickThumbUrl(images) {
  if (!images) return null
  if (typeof images === 'string') return images || null
  if (!Array.isArray(images)) return images.url || null
  if (images.length === 0) return null
  const sorted = [...images].sort((a, b) => (a.width || 9999) - (b.width || 9999))
  const preferred = sorted.find(i => i.ratio === '4_3' || i.ratio === '3_2')
  return (preferred || sorted[0])?.url || null
}

function filterByFollowedArtists(rawEvents, artistNames) {
  const nameSet = new Set(artistNames.map(n => n.toLowerCase()))
  const results = []

  for (const event of rawEvents) {
    const attractions = event._embedded?.attractions || []
    const match = attractions.find(a => a.name && nameSet.has(a.name.toLowerCase()))
    if (!match) continue

    const venue = event._embedded?.venues?.[0]
    const dt = event.dates?.start?.dateTime ||
      `${event.dates?.start?.localDate}T${event.dates?.start?.localTime || '20:00:00'}`

    results.push({
      id: String(event.id),
      artistName: match.name,
      eventName: event.name || match.name,
      eventThumbUrl: pickThumbUrl(event.images || []),
      eventPerformers: (event._embedded?.attractions || []).map(a => a.name).filter(Boolean).join(', ') || null,
      venueName: venue?.name || 'Unknown Venue',
      venueCity: venue?.city?.name || 'Unknown City',
      venueLat: parseFloat(venue?.location?.latitude) || 0,
      venueLon: parseFloat(venue?.location?.longitude) || 0,
      datetime: dt,
      ticketUrl: event.url || null,
      eventUrl: event.url || '',
      thumbUrl: pickThumbUrl(match.images) || pickThumbUrl(event.images || []),
    })
  }

  return results
}

async function fetchNearbyEvents(lat, lon, radiusKm) {
  const apiKey = process.env.TICKETMASTER_API_KEY
  if (!apiKey) return []

  const allEvents = []
  let page = 0
  let totalPages = 1

  while (page < totalPages && page < 5) {
    const url = new URL(TICKETMASTER_API)
    url.searchParams.set('apikey', apiKey)
    url.searchParams.set('latlong', `${lat},${lon}`)
    url.searchParams.set('radius', String(radiusKm))
    url.searchParams.set('unit', 'km')
    url.searchParams.set('classificationName', 'music')
    url.searchParams.set('size', '200')
    url.searchParams.set('page', String(page))
    url.searchParams.set('sort', 'date,asc')

    const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`Ticketmaster request failed: ${res.status}`)

    const data = await res.json()
    totalPages = data.page?.totalPages || 1
    const events = data._embedded?.events || []
    allEvents.push(...events)
    page++
  }

  return allEvents
}

function getConfiguredLocation() {
  const lat = parseFloat(db.getSetting('events_lat') || process.env.EVENTS_LAT || '51.2217')
  const lon = parseFloat(db.getSetting('events_lon') || process.env.EVENTS_LON || '6.7762')
  const radiusKm = parseFloat(db.getSetting('events_radius_km') || process.env.EVENTS_RADIUS_KM || '65')
  return { lat, lon, radiusKm }
}

const EVENTIM_API = 'https://public-api.eventim.com/websearch/search/api/exploration/v1/products'

function normalizeEventimEvent(product, artistName, artistImages) {
  const le = product.typeAttributes?.liveEntertainment
  if (!le?.startDate || !/^\d{4}-\d{2}-\d{2}/.test(le.startDate)) return null
  const loc = le.location || {}
  const geo = loc.geoLocation || {}
  const link = product.link || ''
  const fullLink = link.startsWith('http') ? link : (link ? `https://www.eventim.de${link}` : '')
  // Accept both latitude/longitude and lat/lng field names; null = missing (not 0)
  const venueLat = parseFloat(geo.latitude ?? geo.lat)
  const venueLon = parseFloat(geo.longitude ?? geo.lon ?? geo.lng)
  return {
    id: `ev_${product.productId}_${artistName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    artistName,
    eventName: product.name || artistName,
    eventThumbUrl: product.imageUrl || null,
    eventPerformers: (product.attractions || []).map(a => a.name).filter(Boolean).join(', ') || null,
    venueName: loc.name || 'Unknown Venue',
    venueCity: loc.city || 'Unknown City',
    venueLat: isNaN(venueLat) ? null : venueLat,
    venueLon: isNaN(venueLon) ? null : venueLon,
    datetime: le.startDate.slice(0, 19),
    ticketUrl: fullLink || null,
    eventUrl: fullLink || '',
    thumbUrl: product.imageUrl || pickThumbUrl(artistImages || []) || null,
    price: typeof product.price === 'number' ? product.price : null,
    currency: product.currency || null,
    inStock: typeof product.inStock === 'boolean' ? (product.inStock ? 1 : 0) : null,
  }
}

async function fetchEventimEventsForArtists(artists, { lat, lon, radiusKm } = {}) {
  const filterByGeo = lat != null && lon != null && radiusKm != null
  const allEvents = []
  let hadError = false
  for (const artist of artists) {
    try {
      const artistEvents = []
      let page = 1
      let totalPages = 1
      while (page <= totalPages && page <= 5) {
        const url = new URL(EVENTIM_API)
        url.searchParams.set('webId', 'web__eventim-de')
        url.searchParams.set('language', 'de')
        url.searchParams.set('search_term', artist.name)
        url.searchParams.set('categories', 'Konzerte')
        // Keep the default relevance sort: the search is fuzzy ("Allt" also hits
        // "All", "Allie", "Alles", ...), and sorting by date pushes the artist's
        // own shows past the pages we read.
        url.searchParams.set('top', '50')
        url.searchParams.set('page', String(page))
        url.searchParams.set('retail_partner', 'EVE')
        const res = await fetch(url.toString(), {
          headers: { Accept: 'application/json' },
        })
        if (res.status === 429) {
          console.warn('[events] Eventim rate limited, stopping')
          hadError = true
          return { events: allEvents, hadError }
        }
        if (!res.ok) {
          console.warn(`[events] Eventim request failed for ${artist.name}: ${res.status}`)
          hadError = true
          break
        }
        const data = await res.json()
        totalPages = data.totalPages || 1
        const artistLower = artist.name.toLowerCase()
        const escapedName = artistLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const wordBoundaryRe = new RegExp(`(?:^|[\\s,&/(])${escapedName}(?:[\\s,&/)]|$)`, 'i')
        const tributeRe = /\btribute\b|\bcover\s*band\b|\bcoverband\b|\bcover\s*show\b|\bsalute\s*to\b/i
        // "Linkin Park by Living Theory" / "SOAD by STU" — "{artist} by {tribute}" pattern
        const artistByRe = new RegExp(`^${escapedName}(?:\\s+\\([^)]*\\))?\\s+by\\s+`, 'i')
        for (const product of (data.products || [])) {
          const performers = (product.attractions || []).map(a => (a.name || '').toLowerCase())
          const exactMatch = performers.some(p => p === artistLower)
          const nameMatch = !exactMatch && wordBoundaryRe.test(product.name || '')
          if (!exactMatch && !nameMatch) continue
          const combinedText = [(product.name || ''), ...performers].join(' ')
          if (tributeRe.test(combinedText) || artistByRe.test(product.name || '')) continue
          const normalized = normalizeEventimEvent(product, artist.name, artist.images)
          if (!normalized) continue
          if (filterByGeo) {
            if (normalized.venueLat == null || normalized.venueLon == null) continue
            if (haversineKm(lat, lon, normalized.venueLat, normalized.venueLon) > radiusKm) continue
          }
          artistEvents.push(normalized)
        }
        page++
        await new Promise(r => setTimeout(r, 100))
      }
      // Dedup multiple Eventim products for same show (e.g. "Parkticket - X" vs "X")
      const byDate = new Map()
      for (const ev of artistEvents) {
        const dateKey = ev.datetime.slice(0, 10)
        const existing = byDate.get(dateKey)
        if (!existing) { byDate.set(dateKey, ev); continue }
        const existingClean = existing.eventName === artist.name
        const newClean = ev.eventName === artist.name
        if (!existingClean && newClean) byDate.set(dateKey, ev)
        else if (!existingClean && !newClean && !existing.ticketUrl && ev.ticketUrl) byDate.set(dateKey, ev)
      }
      allEvents.push(...byDate.values())
    } catch (err) {
      console.error(`[events] Eventim fetch failed for ${artist.name}:`, err.message)
      hadError = true
    }
  }
  return { events: allEvents, hadError }
}

const JAMBASE_API = 'https://api.data.jambase.com/v3/events'
const JAMBASE_MONTHLY_LIMIT = 990

function getJambaseBillingPeriod() {
  const now = new Date()
  let year = now.getFullYear()
  let month = now.getMonth() + 1
  if (now.getDate() < 28) {
    month -= 1
    if (month === 0) { month = 12; year -= 1 }
  }
  return `${year}-${String(month).padStart(2, '0')}-28`
}

function checkAndIncrementJambaseQuota() {
  const period = getJambaseBillingPeriod()
  if (db.getSetting('jambase_request_month') !== period) {
    db.setSetting('jambase_request_month', period)
    db.setSetting('jambase_request_count', '0')
  }
  const count = parseInt(db.getSetting('jambase_request_count') || '0')
  if (count >= JAMBASE_MONTHLY_LIMIT) return false
  db.setSetting('jambase_request_count', String(count + 1))
  return true
}

function getJambaseRequestCount() {
  const period = getJambaseBillingPeriod()
  if (db.getSetting('jambase_request_month') !== period) return 0
  return parseInt(db.getSetting('jambase_request_count') || '0')
}

function normalizeJambaseEvent(event, artistName, artistImages) {
  if (!event.startDate || !/^\d{4}-\d{2}-\d{2}/.test(event.startDate)) return null
  const dateOnly = event.startDate.slice(0, 10)
  const timeFromDate = event.startDate.length > 10 ? event.startDate.slice(11, 19) : null
  const rawTime = event.startTime || timeFromDate || '20:00:00'
  const timeOnly = rawTime.length === 5 ? `${rawTime}:00` : rawTime.slice(0, 8)
  const loc = event.location || {}
  const geo = loc.geo || {}
  const addr = loc.address || {}
  const ticketOffer = (event.offers || []).find(o => o.category === 'Tickets' || o.name === 'Tickets')
  const performer = (event.performer || []).find(p => p.name) || {}
  return {
    id: `jb_${event.identifier}`,
    artistName,
    eventName: event.name || artistName,
    eventThumbUrl: pickThumbUrl(event.image || []),
    eventPerformers: (event.performer || []).map(p => p.name).filter(Boolean).join(', ') || null,
    venueName: loc.name || 'Unknown Venue',
    venueCity: addr.addressLocality || 'Unknown City',
    venueLat: parseFloat(geo.latitude) || 0,
    venueLon: parseFloat(geo.longitude) || 0,
    datetime: `${dateOnly}T${timeOnly}`,
    ticketUrl: ticketOffer?.url || null,
    eventUrl: event.url || '',
    thumbUrl: pickThumbUrl(performer.image)
      || pickThumbUrl(event.image || [])
      || pickThumbUrl(artistImages || []),
  }
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLon = (lon2 - lon1) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

async function fetchJambaseEventsForArtists(artists, { lat, lon, radiusKm } = {}) {
  const apiKey = process.env.JAMBASE_API_KEY
  if (!apiKey) return []

  const filterByGeo = lat != null && lon != null && radiusKm != null
  const allEvents = []
  for (const artist of artists) {
    try {
      let page = 1
      let totalPages = 1
      while (page <= totalPages && page <= 5) {
        if (!checkAndIncrementJambaseQuota()) {
          console.warn('[events] Jambase monthly quota (990) reached — stopping Jambase only, Eventim unaffected')
          return allEvents
        }

        const url = new URL(JAMBASE_API)
        url.searchParams.set('artistId', `spotify:${artist.id}`)
        url.searchParams.set('perPage', '50')
        url.searchParams.set('page', String(page))

        const res = await fetch(url.toString(), {
          headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
        })

        if (res.status === 401) {
          const c = parseInt(db.getSetting('jambase_request_count') || '0')
          if (c > 0) db.setSetting('jambase_request_count', String(c - 1))
          console.error('[events] Jambase 401 — API key invalid or expired. Check JAMBASE_API_KEY env var.')
          return allEvents
        }

        if (!res.ok) throw new Error(`Jambase request failed: ${res.status}`)

        const data = await res.json()
        totalPages = data.pagination?.totalPages || 1
        for (const event of (data.events || [])) {
          const normalized = normalizeJambaseEvent(event, artist.name, artist.images)
          if (!normalized) continue
          if (filterByGeo && (normalized.venueLat && normalized.venueLon)) {
            if (haversineKm(lat, lon, normalized.venueLat, normalized.venueLon) > radiusKm) continue
          }
          allEvents.push(normalized)
        }
        page++
      }
    } catch (err) {
      console.error(`[events] Jambase fetch failed for ${artist.name}:`, err.message)
    }
  }
  return allEvents
}

function deduplicateEvents(combined) {
  const seen = new Map()
  for (const event of combined) {
    const key = `${(event.artistName || '').toLowerCase()}_${(event.datetime || '').slice(0, 10)}`
    if (!seen.has(key)) {
      seen.set(key, event)
    } else if (!seen.get(key).ticketUrl && event.ticketUrl) {
      seen.set(key, event)
    }
  }
  return [...seen.values()]
}

module.exports = {
  fetchNearbyEvents, filterByFollowedArtists, pickThumbUrl, getConfiguredLocation,
  fetchEventimEventsForArtists, normalizeEventimEvent,
  fetchJambaseEventsForArtists, normalizeJambaseEvent, deduplicateEvents,
  getJambaseRequestCount, getJambaseBillingPeriod,
}
