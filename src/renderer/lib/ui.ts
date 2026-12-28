import type { Edge, OSPlatform } from '@shared/types'

export interface PairTarget {
  hostId: string | null
  name: string
  platform: OSPlatform
  address: string
  port: number
}

export function osLabel(platform: OSPlatform): string {
  if (platform === 'darwin') return 'Mac'
  if (platform === 'win32') return 'Windows PC'
  if (platform === 'linux') return 'Linux PC'
  return 'Computer'
}

export function osName(platform: OSPlatform): string {
  if (platform === 'darwin') return 'macOS'
  if (platform === 'win32') return 'Windows'
  if (platform === 'linux') return 'Linux'
  return 'Desktop'
}

export function deviceNoun(platform: OSPlatform): string {
  if (platform === 'darwin') return 'Mac'
  if (platform === 'win32') return 'PC'
  return 'computer'
}

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function edgeName(edge: Edge): string {
  return capitalize(edge)
}

export function shortCode(code: string): string {
  const clean = code.replace(/\D/g, '').slice(0, 6)
  return `${clean.slice(0, 3)} ${clean.slice(3)}`.trim()
}

export function joinClasses(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ')
}

export function formatPairedDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(timestamp))
  } catch {
    return 'recently'
  }
}

export function keyCombo(platform: OSPlatform): { ctrl: string; alt: string; space: string } {
  if (platform === 'darwin') return { ctrl: '⌃', alt: '⌥', space: 'Space' }
  return { ctrl: 'Ctrl', alt: 'Alt', space: 'Space' }
}
