export function LogoMark({ size = 32, variant = 'dark' }) {
  const bg = variant === 'green' ? '#1DB954' : '#121212'
  const fg = variant === 'green' ? '#121212' : '#1DB954'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="32" cy="32" r="30" fill={bg} />
      <path d="M20 38 Q32 20 44 38" stroke={fg} strokeWidth="4.5" strokeLinecap="round" />
      <path d="M14 44 Q32 14 50 44" stroke={fg} strokeWidth="3.5" strokeLinecap="round" opacity="0.7" />
      <circle cx="32" cy="44" r="4.5" fill={fg} />
    </svg>
  )
}

export function LogoWordmark({ fontSize = 17 }) {
  return (
    <span
      aria-label="SpotiNews"
      style={{
        fontFamily: "'Montserrat', sans-serif",
        fontSize,
        lineHeight: 1,
        letterSpacing: '-0.3px',
        userSelect: 'none',
      }}
    >
      <span style={{ fontWeight: 400, color: '#FFFFFF' }}>Spoti</span>
      <span style={{ fontWeight: 800, color: '#1DB954' }}>News</span>
    </span>
  )
}
