import { mkdirSync } from 'node:fs'
import sharp from 'sharp'

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FF8A5E"/>
      <stop offset="0.55" stop-color="#FF6B3D"/>
      <stop offset="1" stop-color="#E54E1F"/>
    </linearGradient>
    <radialGradient id="shine" cx="0.22" cy="0.16" r="0.7">
      <stop offset="0" stop-color="#FFD9C7" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#FFD9C7" stop-opacity="0"/>
    </radialGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="26" stdDeviation="26" flood-color="#7A2A0C" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect x="72" y="72" width="880" height="880" rx="212" fill="url(#bg)"/>
  <rect x="72" y="72" width="880" height="880" rx="212" fill="url(#shine)"/>
  <g filter="url(#shadow)">
    <path d="M252 372h292a142 142 0 0 1 0 284H252" fill="none" stroke="#1B1D18" stroke-width="104" stroke-linecap="round"/>
    <circle cx="752" cy="372" r="80" fill="#1B1D18"/>
    <rect x="640" y="318" width="88" height="108" rx="44" fill="#B9EF6F" opacity="0.95"/>
  </g>
</svg>`

mkdirSync('build', { recursive: true })
await sharp(Buffer.from(svg)).resize(1024, 1024).png().toFile('build/icon.png')
console.log('Wrote build/icon.png')
