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
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@example.com'
  webpush.setVapidDetails(subject, publicKey, privateKey)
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
        console.error(`[notifications] Web push error: ${err.statusCode} ${err.message} — ${err.body}`)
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

async function sendTestPush() {
  const subscriptions = db.getPushSubscriptions()
  const payload = JSON.stringify({
    title: 'SpotiNews',
    body: 'Test notification — push is working!',
  })
  let sent = 0
  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload
      )
      sent++
    } catch (err) {
      if (err.statusCode === 410) {
        db.deletePushSubscription(sub.endpoint)
      } else {
        console.error(`[notifications] test push error: ${err.statusCode} ${err.message} — ${err.body}`)
      }
    }
  }
  return sent
}

async function sendEventWebPush(event) {
  const subscriptions = db.getPushSubscriptions()
  const date = new Date(event.datetime).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short',
  })
  const payload = JSON.stringify({
    title: `${event.artist_name} @ ${event.venue_city}`,
    body: `${date} · ${event.venue_name}`,
    spotifyUrl: event.event_url,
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
        console.error(`[notifications] event push error: ${err.statusCode} ${err.message} — ${err.body}`)
      }
    }
  }
}

async function sendEventNtfy(event) {
  const ntfyUrl = db.getSetting('ntfy_url') || process.env.NTFY_URL
  const ntfyTopic = db.getSetting('ntfy_topic') || process.env.NTFY_TOPIC
  if (!ntfyUrl || !ntfyTopic) return
  const date = new Date(event.datetime).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short',
  })
  try {
    await fetch(`${ntfyUrl}/${ntfyTopic}`, {
      method: 'POST',
      headers: {
        Title: `${event.artist_name} @ ${event.venue_city}`,
        Tags: 'microphone',
        Click: event.event_url,
        'Content-Type': 'text/plain',
      },
      body: `${date} · ${event.venue_name}`,
    })
  } catch (err) {
    console.error('[notifications] ntfy event error:', err.message)
  }
}

module.exports = { initVapid, sendWebPush, sendNtfy, sendTestPush, sendEventWebPush, sendEventNtfy }
