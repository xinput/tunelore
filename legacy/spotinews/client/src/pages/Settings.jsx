import { useState, useEffect } from 'react'
import {
  Box, Typography, TextField, Button, AppBar, Toolbar, IconButton,
  Divider, Alert, CircularProgress, Snackbar, Select, MenuItem, FormControl, InputLabel,
  Switch, FormControlLabel,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { useNavigate } from 'react-router-dom'

export default function Settings() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [ntfyUrl, setNtfyUrl] = useState('')
  const [ntfyTopic, setNtfyTopic] = useState('')
  const [pushStatus, setPushStatus] = useState('checking')
  const [lastChecked, setLastChecked] = useState(null)
  const [toast, setToast] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [eventsLat, setEventsLat] = useState('')
  const [eventsLon, setEventsLon] = useState('')
  const [eventsRadiusKm, setEventsRadiusKm] = useState('')
  const [eventsSyncIntervalHours, setEventsSyncIntervalHours] = useState(24)
  const [jambaseRequestCount, setJambaseRequestCount] = useState(0)
  const [jambaseRequestLimit, setJambaseRequestLimit] = useState(990)
  const [metadataProvider, setMetadataProvider] = useState('eventim')
  const [lastEventsSync, setLastEventsSync] = useState(null)
  const [fallbackProviders, setFallbackProviders] = useState(false)

  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then(data => {
      setNtfyUrl(data.ntfyUrl || '')
      setNtfyTopic(data.ntfyTopic || '')
      setLastChecked(data.lastChecked)
      setEventsLat(data.eventsLat || '51.2217')
      setEventsLon(data.eventsLon || '6.7762')
      setEventsRadiusKm(data.eventsRadiusKm || '65')
      setEventsSyncIntervalHours(data.eventsSyncIntervalHours || 24)
      setJambaseRequestCount(data.jambaseRequestCount || 0)
      setJambaseRequestLimit(data.jambaseRequestLimit || 990)
      setMetadataProvider(data.metadataProvider || 'eventim')
      setLastEventsSync(data.lastEventsSync)
      setFallbackProviders(!!data.fallbackProviders)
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

  const showToast = (severity, message) => setToast({ severity, message })

  const handleSaveNtfy = async () => {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ntfyUrl, ntfyTopic }),
    })
    showToast('success', 'ntfy settings saved')
  }

  const handleSaveLocation = async () => {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventsLat, eventsLon, eventsRadiusKm }),
    })
    showToast('success', 'Location saved')
  }

  const handleSaveEventsSyncInterval = async () => {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventsSyncIntervalHours }),
    })
    showToast('success', 'Events sync frequency saved')
  }

  const handleSaveMetadataProvider = async (value) => {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metadataProvider: value }),
    })
    setMetadataProvider(value)
    showToast('success', 'Metadata provider saved')
  }

  const handleToggleFallback = async (value) => {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fallbackProviders: value }),
    })
    setFallbackProviders(value)
    showToast('success', value ? 'Fallback providers enabled' : 'Fallback providers disabled')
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

  const handleTestPush = async () => {
    try {
      const { sent } = await fetch('/api/test-push', { method: 'POST' }).then(r => r.json())
      showToast('success', sent > 0 ? `Test notification sent to ${sent} device(s)` : 'No subscriptions found')
    } catch (err) {
      showToast('error', `Test failed: ${err.message}`)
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

  const handleSyncAll = async () => {
    setSyncing(true)
    await fetch('/api/sync', { method: 'POST' })
    showToast('info', 'Full sync started in background')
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

        <Box>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>Spotify Account</Typography>
          <Button variant="outlined" color="error" onClick={handleDisconnect}>Disconnect Spotify</Button>
        </Box>

        <Divider />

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

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold">Events Location</Typography>
          <Typography variant="body2" color="text.secondary">
            Upcoming concerts within this radius. Used by Eventim (default), Ticketmaster, and Jambase.
          </Typography>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            <TextField
              label="Latitude" value={eventsLat} onChange={e => setEventsLat(e.target.value)}
              size="small" sx={{ flex: 1, minWidth: 100 }}
            />
            <TextField
              label="Longitude" value={eventsLon} onChange={e => setEventsLon(e.target.value)}
              size="small" sx={{ flex: 1, minWidth: 100 }}
            />
            <TextField
              label="Radius (km)" value={eventsRadiusKm} onChange={e => setEventsRadiusKm(e.target.value)}
              size="small" sx={{ width: 110 }}
            />
          </Box>
          <Button variant="contained" onClick={handleSaveLocation} sx={{ alignSelf: 'flex-start' }}>Save</Button>
        </Box>

        <Divider />

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold">Events</Typography>
          {fallbackProviders && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <Typography variant="body2" color="text.secondary">
                Jambase fallback: 990 req/month. Each sync uses 1 req per followed artist.
                When quota hits, Jambase stops — Eventim continues unaffected.
              </Typography>
              <Typography variant="body2" color={jambaseRequestCount >= jambaseRequestLimit ? 'error.main' : 'text.secondary'}>
                This month: {jambaseRequestCount} / {jambaseRequestLimit} Jambase requests
                {jambaseRequestCount >= jambaseRequestLimit ? ' — quota reached, Jambase paused' : ''}
              </Typography>
            </Box>
          )}
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <InputLabel>Sync every</InputLabel>
              <Select
                value={eventsSyncIntervalHours}
                label="Sync every"
                onChange={e => setEventsSyncIntervalHours(Number(e.target.value))}
              >
                <MenuItem value={6}>Every 6 hours</MenuItem>
                <MenuItem value={12}>Every 12 hours</MenuItem>
                <MenuItem value={24}>Every 24 hours</MenuItem>
                <MenuItem value={48}>Every 48 hours</MenuItem>
                <MenuItem value={72}>Every 3 days</MenuItem>
                <MenuItem value={168}>Every week</MenuItem>
              </Select>
            </FormControl>
            <Button variant="contained" onClick={handleSaveEventsSyncInterval} sx={{ height: 40 }}>Save</Button>
          </Box>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <InputLabel>Metadata provider</InputLabel>
              <Select
                value={metadataProvider}
                label="Metadata provider"
                onChange={e => handleSaveMetadataProvider(e.target.value)}
              >
                <MenuItem value="eventim">Eventim (recommended)</MenuItem>
                <MenuItem value="ticketmaster">Ticketmaster</MenuItem>
                <MenuItem value="jambase">Jambase</MenuItem>
              </Select>
            </FormControl>
          </Box>
          <FormControlLabel
            control={
              <Switch
                checked={fallbackProviders}
                onChange={e => handleToggleFallback(e.target.checked)}
                size="small"
              />
            }
            label={
              <Box>
                <Typography variant="body2">Enable Ticketmaster &amp; Jambase as fallback</Typography>
                <Typography variant="caption" color="text.disabled">
                  Queries TM/JB only when Eventim returns errors (rate limit, outage, etc.)
                </Typography>
              </Box>
            }
          />
        </Box>

        <Divider />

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
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button variant="outlined" color="primary" onClick={handleTestPush} sx={{ alignSelf: 'flex-start' }}>Send test</Button>
                <Button variant="outlined" onClick={handleUnsubscribePush} sx={{ alignSelf: 'flex-start' }}>Unsubscribe</Button>
              </Box>
            </Box>
          )}
        </Box>

        <Divider />

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography variant="subtitle1" fontWeight="bold">Sync</Typography>
          {lastChecked && (
            <Typography variant="body2" color="text.secondary">
              Releases last synced: {new Date(parseInt(lastChecked)).toLocaleString()}
            </Typography>
          )}
          {lastEventsSync && (
            <Typography variant="body2" color="text.secondary">
              Events last synced: {new Date(parseInt(lastEventsSync)).toLocaleString()}
            </Typography>
          )}
          <Button variant="outlined" onClick={handleSyncAll} disabled={syncing} sx={{ alignSelf: 'flex-start' }}>
            {syncing ? 'Syncing...' : 'Sync all'}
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
