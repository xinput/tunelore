const Database = require('better-sqlite3')
const path = require('path')

let db = null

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

function _closeDb() {
  if (db) {
    db.close()
    db = null
  }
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
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      artist_name TEXT NOT NULL,
      event_name TEXT,
      event_thumb_url TEXT,
      event_performers TEXT,
      venue_name TEXT NOT NULL,
      venue_city TEXT NOT NULL,
      venue_lat REAL,
      venue_lon REAL,
      datetime TEXT NOT NULL,
      ticket_url TEXT,
      event_url TEXT NOT NULL,
      thumb_url TEXT,
      notified_at INTEGER
    );
  `)
  try { database.exec('ALTER TABLE events ADD COLUMN event_name TEXT') } catch (_) {}
  try { database.exec('ALTER TABLE events ADD COLUMN event_thumb_url TEXT') } catch (_) {}
  try { database.exec('ALTER TABLE events ADD COLUMN event_performers TEXT') } catch (_) {}
  try { database.exec('ALTER TABLE events ADD COLUMN price REAL') } catch (_) {}
  try { database.exec('ALTER TABLE events ADD COLUMN currency TEXT') } catch (_) {}
  try { database.exec('ALTER TABLE events ADD COLUMN in_stock INTEGER') } catch (_) {}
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

function upsertEvent(e) {
  return getDb().prepare(`
    INSERT INTO events
      (id, artist_name, event_name, event_thumb_url, event_performers,
       venue_name, venue_city, venue_lat, venue_lon,
       datetime, ticket_url, event_url, thumb_url,
       price, currency, in_stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      artist_name = excluded.artist_name,
      event_name = COALESCE(excluded.event_name, events.event_name),
      event_thumb_url = COALESCE(excluded.event_thumb_url, events.event_thumb_url),
      event_performers = COALESCE(excluded.event_performers, events.event_performers),
      venue_name = excluded.venue_name,
      venue_city = excluded.venue_city,
      venue_lat = excluded.venue_lat,
      venue_lon = excluded.venue_lon,
      datetime = excluded.datetime,
      ticket_url = COALESCE(excluded.ticket_url, events.ticket_url),
      event_url = excluded.event_url,
      thumb_url = COALESCE(excluded.thumb_url, events.thumb_url),
      price = COALESCE(excluded.price, events.price),
      currency = COALESCE(excluded.currency, events.currency),
      in_stock = excluded.in_stock
  `).run(
    e.id, e.artistName, e.eventName || null, e.eventThumbUrl || null, e.eventPerformers || null,
    e.venueName, e.venueCity, e.venueLat, e.venueLon,
    e.datetime, e.ticketUrl || null, e.eventUrl, e.thumbUrl || null,
    e.price ?? null, e.currency ?? null, e.inStock ?? null
  )
}

function getUpcomingEvents() {
  const now = new Date().toISOString()
  return getDb().prepare(
    "SELECT * FROM events WHERE datetime >= ? AND datetime GLOB '[0-9][0-9][0-9][0-9]-*' ORDER BY datetime ASC"
  ).all(now)
}

function getUnnotifiedEvents() {
  const now = new Date().toISOString()
  return getDb().prepare(
    "SELECT * FROM events WHERE notified_at IS NULL AND datetime >= ? AND datetime GLOB '[0-9][0-9][0-9][0-9]-*' ORDER BY datetime ASC"
  ).all(now)
}

function markEventNotified(id) {
  getDb().prepare('UPDATE events SET notified_at = ? WHERE id = ?').run(Date.now(), id)
}

module.exports = {
  getDb, saveTokens, getTokens, clearTokens,
  insertRelease, getUnnotifiedReleases, markNotified, getReleases,
  savePushSubscription, deletePushSubscription, getPushSubscriptions,
  getSetting, setSetting, _closeDb,
  upsertEvent, getUpcomingEvents, getUnnotifiedEvents, markEventNotified,
}
