import { Card, CardContent, CardMedia, Typography, Chip, Box, useTheme, useMediaQuery } from '@mui/material'
import AlbumIcon from '@mui/icons-material/Album'
import { formatDistanceToNow, parseISO } from 'date-fns'

const CHIP_STYLES = {
  album: { bgcolor: '#1DB954', color: '#121212', border: 'none' },
  single: { bgcolor: '#535353', color: '#FFFFFF', border: 'none' },
  ep:     { bgcolor: 'transparent', color: '#B3B3B3', border: '1px solid #535353' },
}

const COVER_BG = {
  album: '#1a3d28',
  single: '#2e2e2e',
  ep:     '#2a2a2a',
}

export default function ReleaseCard({ release }) {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const imgSize = isMobile ? 56 : 80

  const handleClick = () => {
    const url = release.spotify_url || release.spotify_uri
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    document.body.appendChild(a)
    try { a.click() } finally { document.body.removeChild(a) }
  }

  let relativeDate = ''
  try {
    relativeDate = formatDistanceToNow(parseISO(release.release_date), { addSuffix: true })
  } catch {
    relativeDate = release.release_date
  }

  const chipStyle = CHIP_STYLES[release.type] || CHIP_STYLES.single

  return (
    <Card
      onClick={handleClick}
      elevation={0}
      sx={{
        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 1.5,
        p: 1, border: '1px solid', borderColor: 'divider',
        transition: 'opacity 0.15s', '&:hover': { opacity: 0.8 },
        '&:active': { opacity: 0.6 },
      }}
    >
      {release.cover_url ? (
        <CardMedia
          component="img"
          image={release.cover_url}
          alt={release.title}
          sx={{ width: imgSize, height: imgSize, borderRadius: 1.5, flexShrink: 0 }}
        />
      ) : (
        <Box sx={{
          width: imgSize, height: imgSize, borderRadius: 1.5, flexShrink: 0,
          bgcolor: COVER_BG[release.type] || '#2e2e2e',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <AlbumIcon sx={{ color: '#535353', fontSize: imgSize * 0.5 }} />
        </Box>
      )}
      <CardContent sx={{ flex: 1, p: '4px !important', overflow: 'hidden' }}>
        <Typography variant="body2" fontWeight="600" noWrap title={release.title}>
          {release.title}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap display="block">
          {release.artist_name}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
          <Chip
            label={release.type.toUpperCase()}
            size="small"
            sx={{
              ...chipStyle,
              height: 18,
              fontSize: '0.6rem',
              borderRadius: 1,
              '& .MuiChip-label': { px: 0.75 },
            }}
          />
          <Typography variant="caption" color="text.disabled">{relativeDate}</Typography>
        </Box>
      </CardContent>
    </Card>
  )
}
