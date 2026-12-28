import { describe, expect, it } from 'vitest'
import { describeDisplayCaptureError } from '../src/renderer/lib/captureError'

function namedError(name: string, message: string): Error {
  const error = new Error(message)
  error.name = name
  return error
}

describe('describeDisplayCaptureError', () => {
  it('explains Chromium "Invalid capture constraints" on a Mac as a Screen Recording grant issue', () => {
    const message = describeDisplayCaptureError(namedError('AbortError', 'Invalid capture constraints'), 'darwin')
    expect(message).not.toMatch(/invalid capture constraints/i)
    expect(message).toMatch(/Mac could not share its screen/i)
    expect(message).toMatch(/Screen Recording/)
    expect(message).toMatch(/reopen Drift/i)
    expect(message).toMatch(/remove it with the − button/i)
  })

  it('gives Windows-specific guidance for the same Chromium error', () => {
    const message = describeDisplayCaptureError(namedError('AbortError', 'Invalid capture constraints'), 'win32')
    expect(message).not.toMatch(/invalid capture constraints/i)
    expect(message).toMatch(/PC could not share its screen/i)
    expect(message).not.toMatch(/Screen Recording/)
    expect(message).toMatch(/display on and unlocked/i)
  })

  it('maps NotAllowedError to permission guidance', () => {
    expect(describeDisplayCaptureError(namedError('NotAllowedError', 'Permission denied'), 'darwin')).toMatch(
      /Mac blocked screen sharing/i,
    )
    expect(describeDisplayCaptureError(namedError('NotAllowedError', 'Permission denied'), 'win32')).toMatch(
      /Close other apps/i,
    )
  })

  it('falls back to the original message for other failures', () => {
    expect(describeDisplayCaptureError(namedError('OverconstrainedError', 'Cannot satisfy constraint'), 'darwin')).toBe(
      'Cannot satisfy constraint',
    )
    expect(describeDisplayCaptureError(null, 'win32')).toBe('Could not capture the screen.')
  })
})
