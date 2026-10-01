import { useState, useEffect, useCallback } from 'react'
import {
  Box, Typography, CircularProgress, IconButton, Snackbar, Alert, Button,
} from '@mui/material'
import SyncIcon from '@mui/icons-material/Sync'
import AppLayout from '../components/AppLayout'
import EventCard from '../components/EventCard'
import EventDetailSheet from '../components/EventDetailSheet'
import { LogoMark } from '../components/Logo'

export default function Events() {
  const [events, setEvents] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [toast, setToast] = useState(null)
  const [selectedEvent, setSelectedEvent] = useState(null)

  const loadEvents = useCallback(() => {
    fetch('/api/events').then(r => r.json()).then(setEvents)
  }, [])

  useEffect(() => { loadEvents() }, [loadEvents])

  const handleSync = async () => {
    setSyncing(true)
    try {
      await fetch('/api/sync/events', { method: 'POST' })
      setToast({ severity: 'info', message: 'Events sync started — check back in a moment' })
      setTimeout(() => { loadEvents(); setSyncing(false) }, 5000)
    } catch {
      setSyncing(false)
    }
  }

  if (!events) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <CircularProgress color="primary" />
      </Box>
    )
  }

  return (
    <AppLayout
      activeTab="events"
      extraActions={
        <IconButton onClick={handleSync} disabled={syncing} title="Sync events" size="small">
          <SyncIcon sx={{ animation: syncing ? 'spin 1s linear infinite' : 'none' }} />
        </IconButton>
      }
    >
      <style>{`@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }`}</style>

      {events.length === 0 ? (
        <Box sx={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', minHeight: '70vh', gap: 2,
        }}>
          <LogoMark size={64} variant="dark" />
          <Typography color="text.secondary">No upcoming events near you.</Typography>
          <Button variant="contained" onClick={handleSync} disabled={syncing} startIcon={<SyncIcon />}>
            Sync now
          </Button>
        </Box>
      ) : (
        <Box sx={{ maxWidth: 600, mx: 'auto', px: { xs: 1.5, sm: 3 }, mt: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {events.map(event => (
            <EventCard
              key={event.id}
              event={event}
              onOpenDetail={() => setSelectedEvent(event)}
            />
          ))}
        </Box>
      )}

      <EventDetailSheet
        event={selectedEvent}
        open={!!selectedEvent}
        onClose={() => setSelectedEvent(null)}
      />

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast(null)}>
        <Alert severity={toast?.severity} onClose={() => setToast(null)}>{toast?.message}</Alert>
      </Snackbar>
    </AppLayout>
  )
}
