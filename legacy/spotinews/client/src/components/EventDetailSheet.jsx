import { Drawer, Box, Typography, Chip, Button } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import MicIcon from '@mui/icons-material/Mic'
import FestivalIcon from '@mui/icons-material/MusicNote'
import { getEventTitle } from '../utils/eventTitle'

function openExternal(url) {
  const a = document.createElement('a')
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  try { a.click() } finally { document.body.removeChild(a) }
}

function formatPrice(price, currency) {
  if (price == null) return null
  if (price === 0) return 'Free'
  try {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: currency || 'EUR' }).format(price)
  } catch {
    return `${price} ${currency || ''}`
  }
}

export default function EventDetailSheet({ event, open, onClose }) {
  if (!event) return null

  const isFestival = event.is_festival
  const posterUrl = event.event_thumb_url || event.thumb_url
  const title = getEventTitle(event)

  const date = new Date(event.datetime).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
  const time = new Date(event.datetime).toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit',
  })

  const performerNames = (() => {
    if (isFestival) return (event.artist_name || '').split(' · ').filter(Boolean)
    if (event.event_performers) return event.event_performers.split(', ').filter(Boolean)
    return [event.artist_name]
  })()

  const priceStr = event.in_stock !== 0 ? formatPrice(event.price, event.currency) : null
  const soldOut = event.in_stock === 0

  const posterPanel = posterUrl ? (
    <Box
      component="img"
      src={posterUrl}
      alt={title}
      sx={{
        // Natural size, never upscale — shrink only if container is smaller
        width: 'auto',
        height: 'auto',
        maxWidth: '100%',
        maxHeight: '100%',
        display: 'block',
      }}
    />
  ) : (
    <Box sx={{
      width: '100%', height: '100%',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {isFestival
        ? <FestivalIcon sx={{ color: '#535353', fontSize: 72 }} />
        : <MicIcon sx={{ color: '#535353', fontSize: 72 }} />}
    </Box>
  )

  const detailsPanel = (
    <Box sx={{ px: 2.5, pt: 2, pb: 4, display: 'flex', flexDirection: 'column', gap: 2.5 }}>

      {/* Title + date + venue */}
      <Box>
        <Typography variant="h6" fontWeight={700} gutterBottom>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{date} · {time}</Typography>
        <Typography variant="body2" color="text.secondary">{event.venue_name}, {event.venue_city}</Typography>
      </Box>

      {/* Performers */}
      {performerNames.length > 0 && (
        <Box>
          <Typography variant="caption" color="text.disabled"
            sx={{ textTransform: 'uppercase', letterSpacing: 1, display: 'block', mb: 1 }}>
            Performers
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {performerNames.map((name, i) => (
              <Chip
                key={`${i}-${name}`}
                label={name}
                size="small"
                icon={<OpenInNewIcon sx={{ fontSize: '12px !important' }} />}
                onClick={() => openExternal(`https://open.spotify.com/search/${encodeURIComponent(name)}`)}
                sx={{ cursor: 'pointer' }}
              />
            ))}
          </Box>
        </Box>
      )}

      {/* Price / availability */}
      {(soldOut || priceStr) && (
        <Box>
          <Typography variant="caption" color="text.disabled"
            sx={{ textTransform: 'uppercase', letterSpacing: 1, display: 'block', mb: 0.5 }}>
            Availability
          </Typography>
          {soldOut
            ? <Chip label="Sold out" size="small" color="error" variant="outlined" />
            : priceStr === 'Free'
              ? <Chip label="Free" size="small" color="success" variant="outlined" />
              : <Typography variant="body2">From {priceStr}</Typography>}
        </Box>
      )}

      {/* Ticket / Info button */}
      {(event.ticket_url || event.event_url) && (
        <Button
          variant={event.ticket_url ? 'contained' : 'outlined'}
          fullWidth
          onClick={() => openExternal(event.ticket_url || event.event_url)}
          sx={{ borderRadius: 50, textTransform: 'none', fontWeight: 700 }}
        >
          {event.ticket_url ? 'Get Tickets' : 'Event Info'}
        </Button>
      )}

    </Box>
  )

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      PaperProps={{
        sx: {
          borderRadius: '16px 16px 0 0',
          overflow: 'hidden',
          // Mobile: max 85vh scrollable; Desktop: fixed 70vh split pane
          maxHeight: { xs: '85vh', md: '70vh' },
        },
      }}
    >
      {/* Drag handle — mobile only */}
      <Box sx={{ display: { xs: 'flex', md: 'none' }, justifyContent: 'center', pt: 1.5, pb: 0.5, flexShrink: 0 }}>
        <Box sx={{ width: 32, height: 4, borderRadius: 2, bgcolor: 'divider' }} />
      </Box>

      {/* Mobile: stacked layout */}
      <Box sx={{ display: { xs: 'flex', md: 'none' }, flexDirection: 'column', overflow: 'auto', flex: 1 }}>
        <Box sx={{ width: '100%', bgcolor: '#0d0d0d', maxHeight: 220, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 1.5 }}>
          {posterPanel}
        </Box>
        {detailsPanel}
      </Box>

      {/* Desktop: split pane */}
      <Box sx={{ display: { xs: 'none', md: 'flex' }, flexDirection: 'row', height: '100%' }}>
        {/* Poster — left, capped at 300px, dark bg, padding keeps image from touching edges */}
        <Box sx={{
          width: '35%',
          maxWidth: 300,
          flexShrink: 0,
          bgcolor: '#0d0d0d',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          p: 2,
        }}>
          {posterPanel}
        </Box>

        {/* Details — right, scrollable */}
        <Box sx={{ flex: 1, overflow: 'auto' }}>
          {/* Drag handle for desktop too */}
          <Box sx={{ display: 'flex', justifyContent: 'center', pt: 1.5, pb: 0.5 }}>
            <Box sx={{ width: 32, height: 4, borderRadius: 2, bgcolor: 'divider' }} />
          </Box>
          {detailsPanel}
        </Box>
      </Box>
    </Drawer>
  )
}
