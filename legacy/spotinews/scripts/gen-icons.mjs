import { Resvg } from '@resvg/resvg-js'
import { writeFileSync, mkdirSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const SVG = `<svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="32" cy="32" r="30" fill="#1DB954"/>
  <path d="M20 38 Q32 20 44 38" stroke="#121212" stroke-width="4.5" stroke-linecap="round" fill="none"/>
  <path d="M14 44 Q32 14 50 44" stroke="#121212" stroke-width="3.5" stroke-linecap="round" fill="none" opacity="0.7"/>
  <circle cx="32" cy="44" r="4.5" fill="#121212"/>
</svg>`

function render(size) {
  try {
    const resvg = new Resvg(SVG, { fitTo: { mode: 'width', value: size } })
    return resvg.render().asPng()
  } catch (err) {
    console.error(`Failed to render ${size}px icon:`, err.message)
    process.exit(1)
  }
}

try {
  const iconsDir = resolve(__dirname, '../client/public/icons')
  mkdirSync(iconsDir, { recursive: true })
  writeFileSync(resolve(iconsDir, 'icon-192.png'), render(192))
  writeFileSync(resolve(iconsDir, 'icon-512.png'), render(512))
  console.log('✓ icon-192.png')
  console.log('✓ icon-512.png')
} catch (err) {
  console.error('Icon generation failed:', err.message)
  process.exit(1)
}
