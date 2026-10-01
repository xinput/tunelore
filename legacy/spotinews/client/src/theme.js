import { createTheme } from '@mui/material/styles'

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#1DB954' },
    secondary: { main: '#B3B3B3' },
    background: { default: '#121212', paper: '#282828' },
    text: { primary: '#FFFFFF', secondary: '#B3B3B3', disabled: '#535353' },
    divider: '#282828',
    success: { main: '#1DB954' },
    error: { main: '#F2B8B5' },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"Roboto", sans-serif',
    h6: { fontWeight: 700 },
  },
  components: {
    MuiCard: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiAppBar: { styleOverrides: { root: { backgroundImage: 'none', backgroundColor: '#121212' } } },
    MuiButton: { styleOverrides: { root: { borderRadius: 50, textTransform: 'none', fontWeight: 700 } } },
  },
})

export default theme
