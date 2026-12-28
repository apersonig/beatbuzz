import type { OSPlatform } from '@shared/types'

const MAC_SCREEN_HELP =
  'Open System Settings → Privacy & Security → Screen Recording and allow Drift, then quit and reopen Drift and connect again. If Drift is already allowed there, remove it with the − button, add it again, and restart Drift.'

/**
 * Turn a getDisplayMedia failure into a message that names the computer that
 * could not share its screen and the next step.
 *
 * Chromium reports a display media request that was answered without a source
 * as AbortError "Invalid capture constraints". On a Mac that usually means the
 * Screen Recording permission is not active in this run of the app, because
 * macOS applies a new grant only after the app is quit and opened again.
 */
export function describeDisplayCaptureError(error: unknown, platform: OSPlatform): string {
  const name = (error as { name?: string } | null)?.name
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const message = raw.trim()

  if (name === 'NotAllowedError') {
    if (platform === 'darwin') return `The Mac blocked screen sharing. ${MAC_SCREEN_HELP}`
    if (platform === 'win32') return 'The PC could not share its screen. Close other apps that may be capturing the screen, then connect again.'
    return 'The other computer could not share its screen. Connect again.'
  }

  if (
    name === 'AbortError' ||
    name === 'NotFoundError' ||
    name === 'NotReadableError' ||
    /invalid capture constraints/i.test(message)
  ) {
    if (platform === 'darwin') return `The Mac could not share its screen. ${MAC_SCREEN_HELP}`
    if (platform === 'win32') return 'The PC could not share its screen. Keep its display on and unlocked, then connect again.'
    return 'The other computer could not share its screen. Connect again.'
  }

  return message || 'Could not capture the screen.'
}
