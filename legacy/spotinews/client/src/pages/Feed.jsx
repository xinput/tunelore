import { useState, useEffect, useCallback } from 'react'
import {
  Box, Typography, Grid, CircularProgress, Button,
  IconButton, Snackbar, Alert,
} from '@mui/material'
import SyncIcon from '@mui/icons-material/Sync'
import ReleaseCard from '../components/ReleaseCard'
import AppLayout from '../components/AppLayout'
import { LogoMark } from '../components/Logo'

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

  const loadReleases = useCallback(() => {
    fetch('/api/releases').then(r => r.json()).then(setReleases)
  }, [])

  useEffect(() => { loadReleases() }, [loadReleases])

  const handleSync = async () => {
    setSyncing(true)
    try {
      await fetch('/api/sync/releases', { method: 'POST' })
      setToast({ severity: 'info', message: 'Release sync started — check back in a moment' })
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
    <AppLayout
      activeTab="releases"
      extraActions={
        <IconButton onClick={handleSync} disabled={syncing} title="Sync now" size="small">
          <SyncIcon sx={{ animation: syncing ? 'spin 1s linear infinite' : 'none' }} />
        </IconButton>
      }
    >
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
    </AppLayout>
  )
}
