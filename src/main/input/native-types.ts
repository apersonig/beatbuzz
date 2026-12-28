import type { Edge, MouseButton, RemoteInputEvent } from '../../shared/types'
import type { HotkeyAction } from './shortcut-tracker'

export interface DisplayBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface Injectable {
  readonly supported: boolean
  /** Returns null when ready, otherwise a human-readable reason. */
  unavailableReason(): string | null
  getBounds(): DisplayBounds
  moveTo(x: number, y: number): void
  button(button: MouseButton, action: 'down' | 'up', x: number, y: number): void
  wheel(deltaX: number, deltaY: number): void
  key(code: string, action: 'down' | 'up'): void
  releaseAll(heldKeys: Iterable<string>, heldButtons: Iterable<MouseButton>): void
  dispose(): void
}

export interface CaptureCallbacks {
  onEnter(edge: Edge, xNorm: number, yNorm: number): void
  onInput(event: RemoteInputEvent): void
  onHotkey(action: HotkeyAction): void
}

export interface Capturable {
  readonly supported: boolean
  /** Returns null on success, otherwise a human-readable reason. */
  start(): string | null
  stop(): void
  /** Set the edge that should start remote control, or null to disarm. */
  setArmed(edge: Edge | null): void
  setCaptured(captured: boolean): void
  isRunning(): boolean
  /** Hide the local pointer while the remote machine owns input. */
  setCursorHidden(hidden: boolean): void
  dispose(): void
}
