import { Box, Button, Typography, Alert } from '@mui/material'
import { useSearchParams } from 'react-router-dom'
import { LogoMark, LogoWordmark } from '../components/Logo'

export default function Login() {
  const [params] = useSearchParams()
  const authError = params.get('auth_error')

  return (
    <Box sx={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', minHeight: '100vh', gap: 3, p: 3,
      bgcolor: 'background.default',
    }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
        <LogoMark size={72} variant="green" />
        <LogoWordmark fontSize={28} />
        <Typography
          sx={{
            fontFamily: "'Montserrat', sans-serif",
            fontSize: 11,
            fontWeight: 400,
            letterSpacing: '2px',
            textTransform: 'uppercase',
            color: '#535353',
          }}
        >
          Release Tracker
        </Typography>
      </Box>

      <Typography variant="body1" color="text.secondary" textAlign="center" maxWidth={300}>
        Never miss a drop from artists you follow.
      </Typography>

      {authError && (
        <Alert severity="error" sx={{ maxWidth: 320, width: '100%' }}>
          Spotify authentication failed. Please try again.
        </Alert>
      )}

      <Button
        variant="contained"
        size="large"
        href="/auth/login"
        sx={{ px: 5, py: 1.5, fontSize: 15 }}
      >
        Connect Spotify
      </Button>
    </Box>
  )
}
