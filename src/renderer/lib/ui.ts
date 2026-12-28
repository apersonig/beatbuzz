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

export function keyCombo(platform: OSPlatform): { ctrl: string; alt: string; space: string } {
  if (platform === 'darwin') return { ctrl: '⌃', alt: '⌥', space: 'Space' }
  return { ctrl: 'Ctrl', alt: 'Alt', space: 'Space' }
}

/** Shown with macOS permission alerts: macOS applies a new grant only after Drift starts again. */
export const MAC_PERMISSION_HINT =
  'Already allowed in System Settings? Restart Drift. If Drift still asks after a restart, remove it with the − button in System Settings, add it again, and restart.'

/** Shown after the user opened System Settings or answered the permission prompt. */
export const MAC_RESTART_HINT =
  'Restart Drift so macOS applies the change. If it still asks after a restart, remove Drift with the − button in System Settings, add it again, and restart.'
