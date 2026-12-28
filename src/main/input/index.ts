import type { MouseButton } from '../../shared/types'
import type { Capturable, CaptureCallbacks, DisplayBounds, Injectable } from './native-types'

class UnsupportedInjector implements Injectable {
  readonly supported = false

  unavailableReason(): string | null {
    return 'Remote control is available on Windows and macOS only.'
  }

  getBounds(): DisplayBounds {
    return { x: 0, y: 0, width: 1920, height: 1080 }
  }

  moveTo(): void {
    // no-op
  }

  button(_button: MouseButton, _action: 'down' | 'up'): void {
    // no-op
  }

  wheel(): void {
    // no-op
  }

  key(): void {
    // no-op
  }

  releaseAll(): void {
    // no-op
  }

  dispose(): void {
    // no-op
  }
}

class UnsupportedCapture implements Capturable {
  readonly supported = false

  start(): string | null {
    return 'Input capture is available on Windows and macOS only.'
  }

  stop(): void {
    // no-op
  }

  setArmed(): void {
    // no-op
  }

  setCaptured(): void {
    // no-op
  }

  setCursorHidden(): void {
    // no-op
  }

  isRunning(): boolean {
    return false
  }

  dispose(): void {
    // no-op
  }
}

export function createPlatformInjector(): Injectable {
  if (process.platform === 'win32') {
    // Lazy so platform modules only load their native libraries on that OS.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('./windows') as typeof import('./windows')
    return mod.createWindowsInjector()
  }
  if (process.platform === 'darwin') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('./macos') as typeof import('./macos')
    return mod.createMacInjector()
  }
  return new UnsupportedInjector()
}

export function createPlatformCapture(callbacks: CaptureCallbacks): Capturable {
  if (process.platform === 'win32') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('./windows') as typeof import('./windows')
    return mod.createWindowsCapture(callbacks)
  }
  if (process.platform === 'darwin') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('./macos') as typeof import('./macos')
    return mod.createMacCapture(callbacks)
  }
  return new UnsupportedCapture()
}
