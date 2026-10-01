import { Box, AppBar, Toolbar, Tabs, Tab, IconButton } from '@mui/material'
import SettingsIcon from '@mui/icons-material/Settings'
import { useNavigate } from 'react-router-dom'
import { LogoMark, LogoWordmark } from './Logo'

export default function AppLayout({ children, activeTab, extraActions }) {
  const navigate = useNavigate()

  return (
    <Box sx={{ pb: 4, minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="sticky" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
        <Toolbar sx={{ gap: 1 }}>
          <LogoMark size={28} variant="dark" />
          <Box sx={{ flex: 1 }}>
            <LogoWordmark fontSize={17} />
          </Box>
          {extraActions}
          <IconButton onClick={() => navigate('/settings')} title="Settings" size="small">
            <SettingsIcon />
          </IconButton>
        </Toolbar>
        <Tabs
          value={activeTab}
          textColor="primary"
          indicatorColor="primary"
          sx={{ minHeight: 40, px: 1 }}
        >
          <Tab
            label="Releases"
            value="releases"
            onClick={() => navigate('/')}
            sx={{ minHeight: 40, py: 0, fontSize: '0.8rem' }}
          />
          <Tab
            label="Events"
            value="events"
            onClick={() => navigate('/events')}
            sx={{ minHeight: 40, py: 0, fontSize: '0.8rem' }}
          />
        </Tabs>
      </AppBar>
      {children}
    </Box>
  )
}
