import { useState, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { ThemeProvider, CssBaseline } from '@mui/material'
import theme from './theme'
import Feed from './pages/Feed'
import Events from './pages/Events'
import Settings from './pages/Settings'
import Login from './pages/Login'

export default function App() {
  const [status, setStatus] = useState(null)

  useEffect(() => {
    fetch('/api/status')
      .then(r => r.json())
      .then(setStatus)
      .catch(() => setStatus({ authenticated: false }))
  }, [])

  if (!status) return null

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login onAuth={() => setStatus({ authenticated: true })} />} />
          <Route path="/settings" element={status.authenticated ? <Settings /> : <Navigate to="/login" replace />} />
          <Route path="/events" element={status.authenticated ? <Events /> : <Navigate to="/login" replace />} />
          <Route path="/" element={status.authenticated ? <Feed /> : <Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  )
}
