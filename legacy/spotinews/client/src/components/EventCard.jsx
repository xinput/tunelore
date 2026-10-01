import { Box, Typography, Button, IconButton, Tooltip } from '@mui/material'
import MicIcon from '@mui/icons-material/Mic'
import FestivalIcon from '@mui/icons-material/MusicNote'
import CalendarTodayIcon from '@mui/icons-material/CalendarToday'
import { getEventTitle } from '../utils/eventTitle'

function fmtIcs(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

function buildIcs(event) {
  const isFestival = event.is_festival
  const start = new Date(event.datetime)
  const end = new Date(start.getTime() + 3 * 60 * 60 * 1000)
  const now = new Date()
  const summary = getEventTitle(event)

  const performers = isFestival ? event.artist_name : event.event_performers
  const description = [
    performers ? `Artists: ${performers}` : null,
    event.ticket_url ? `Tickets: ${event.ticket_url}` : null,
    event.event_url && event.event_url !== event.ticket_url ? `Info: ${event.event_url}` : null,
  ].filter(Boolean).join('\\n')

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SpotiNews//Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@spotinews`,
    `DTSTAMP:${fmtIcs(now)}`,
    `DTSTART:${fmtIcs(start)}`,
    `DTEND:${fmtIcs(end)}`,
    `SUMMARY:${summary}`,
    `LOCATION:${event.venue_name}, ${event.venue_city}`,
    description ? `DESCRIPTION:${description}` : null,
    `URL:${event.ticket_url || event.event_url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean).join('\r\n')

  return lines
}

export default function EventCard({ event, onOpenDetail }) {
  const isFestival = event.is_festival
  const title = getEventTitle(event)
  const subArtists = event.artist_name && event.artist_name !== title
    ? event.artist_name
    : null
  const date = new Date(event.datetime).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short',
  })

  const handleAction = (e) => {
    e.stopPropagation()
    const url = event.ticket_url || event.event_url
    const a = document.createElement('a')
    a.href = url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    document.body.appendChild(a)
    try { a.click() } finally { document.body.removeChild(a) }
  }

  const handleAddToCalendar = (e) => {
    e.stopPropagation()
    const ics = buildIcs(event)
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${title.replace(/\s+/g, '_')}_${event.venue_city}.ics`
    document.body.appendChild(a)
    try { a.click() } finally { document.body.removeChild(a) }
    URL.revokeObjectURL(url)
  }

  return (
    <Box
      onClick={onOpenDetail}
      role={onOpenDetail ? 'button' : undefined}
      sx={{
        display: 'flex', alignItems: 'flex-start', gap: 1.5,
        p: 1.5, borderRadius: 3, bgcolor: 'background.paper',
        border: '1px solid', borderColor: 'divider',
        cursor: onOpenDetail ? 'pointer' : 'default',
        transition: 'border-color 0.15s',
        '&:hover': onOpenDetail ? { borderColor: 'primary.main' } : {},
      }}
    >
      {event.thumb_url ? (
        <Box
          component="img"
          src={event.thumb_url}
          alt={title}
          sx={{ width: 48, height: 48, borderRadius: 1.5, objectFit: 'cover', flexShrink: 0, mt: 0.25 }}
        />
      ) : (
        <Box sx={{
          width: 48, height: 48, borderRadius: 1.5, flexShrink: 0, mt: 0.25,
          bgcolor: '#282828', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {isFestival
            ? <FestivalIcon sx={{ color: '#535353', fontSize: 24 }} />
            : <MicIcon sx={{ color: '#535353', fontSize: 24 }} />}
        </Box>
      )}

      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" fontWeight={700} noWrap sx={{ mb: 0.25 }}>
          {title}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap display="block">
          {date} · {event.venue_city} · {event.venue_name}
        </Typography>
        {subArtists && (
          <Typography variant="caption" color="text.disabled" noWrap display="block">
            {subArtists}
          </Typography>
        )}
      </Box>

      <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexShrink: 0 }}>
        <Tooltip title="Add to calendar">
          <IconButton size="small" onClick={handleAddToCalendar} sx={{ color: 'text.secondary' }}>
            <CalendarTodayIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>

        <Button
          size="small"
          variant={event.ticket_url ? 'contained' : 'outlined'}
          onClick={handleAction}
          sx={{
            borderRadius: 50, textTransform: 'none', fontWeight: 700,
            fontSize: '0.7rem', py: 0.5, px: 1.5,
            ...(event.ticket_url ? {} : { color: 'text.secondary', borderColor: '#535353' }),
          }}
        >
          {event.ticket_url ? 'Tickets' : 'Info'}
        </Button>
      </Box>
    </Box>
  )
}
