import { oppositeEdge } from '../../shared/keymap'
import type { Edge, MouseButton, RemoteInputEvent } from '../../shared/types'
import type { Injectable } from './native-types'

export interface BeginInput {
  edge: Edge
  /** Normalised position (0..1) along the controller edge, used to line up the cursor. */
  y: number
}

export type ApplyResult = 'none' | 'returned'

const ENTRY_INSET = 28

/**
 * Applies relative remote input to the local machine while it is being controlled.
 * Tracks the remote pointer so that pushing against the side facing the controller
 * hands control back cleanly.
 */
export class TargetController {
  private active = false
  private returnEdge: Edge = 'left'
  private x = 0
  private y = 0
  private width = 1
  private height = 1
  private readonly heldKeys = new Set<string>()
  private readonly heldButtons = new Set<MouseButton>()

  constructor(private readonly injector: Injectable) {}

  isActive(): boolean {
    return this.active
  }

  /** Returns null on success, otherwise a human-readable reason. */
  start(input: BeginInput): string | null {
    if (this.active) this.end()
    const reason = this.injector.unavailableReason()
    if (reason) return reason
    let bounds: { width: number; height: number }
    try {
      bounds = this.injector.getBounds()
    } catch {
      return 'Could not read the display size.'
    }
    if (bounds.width < 2 || bounds.height < 2) return 'No display is available to control.'

    this.width = bounds.width
    this.height = bounds.height
    this.returnEdge = oppositeEdge(input.edge)
    const inset = Math.min(ENTRY_INSET, Math.floor(Math.min(bounds.width, bounds.height) / 4))
    const along = Math.max(1, Math.min(bounds.width - 2, Math.round(input.y * (bounds.width - 1))))
    const heightAt = Math.max(1, Math.min(bounds.height - 2, Math.round(input.y * (bounds.height - 1))))

    switch (this.returnEdge) {
      case 'left':
        this.x = inset
        this.y = heightAt
        break
      case 'right':
        this.x = bounds.width - 1 - inset
        this.y = heightAt
        break
      case 'top':
        this.x = along
        this.y = inset
        break
      case 'bottom':
        this.x = along
        this.y = bounds.height - 1 - inset
        break
    }

    this.active = true
    this.heldKeys.clear()
    this.heldButtons.clear()
    this.injector.moveTo(this.x, this.y)
    return null
  }

  apply(event: RemoteInputEvent): ApplyResult {
    if (!this.active) return 'none'
    switch (event.type) {
      case 'move': {
        const nextX = this.x + event.dx
        const nextY = this.y + event.dy
        const shouldReturn =
          (this.returnEdge === 'left' && nextX <= 0 && event.dx < 0) ||
          (this.returnEdge === 'right' && nextX >= this.width - 1 && event.dx > 0) ||
          (this.returnEdge === 'top' && nextY <= 0 && event.dy < 0) ||
          (this.returnEdge === 'bottom' && nextY >= this.height - 1 && event.dy > 0)
        if (shouldReturn) {
          this.end()
          return 'returned'
        }
        const x = Math.max(0, Math.min(this.width - 1, nextX))
        const y = Math.max(0, Math.min(this.height - 1, nextY))
        if (x !== this.x || y !== this.y) {
          this.x = x
          this.y = y
          this.injector.moveTo(x, y)
        }
        return 'none'
      }
      case 'button':
        if (event.action === 'down') this.heldButtons.add(event.button)
        else this.heldButtons.delete(event.button)
        this.injector.button(event.button, event.action, this.x, this.y)
        return 'none'
      case 'wheel':
        this.injector.wheel(event.deltaX, event.deltaY)
        return 'none'
      case 'key':
        if (event.action === 'down') this.heldKeys.add(event.code)
        else this.heldKeys.delete(event.code)
        this.injector.key(event.code, event.action)
        return 'none'
    }
  }

  /** Stop injecting and release anything still held on the remote machine. */
  end(): void {
    if (!this.active) return
    this.active = false
    try {
      this.injector.releaseAll(this.heldKeys, this.heldButtons)
    } catch (error) {
      console.error('[drift] failed to release remote input', error)
    }
    this.heldKeys.clear()
    this.heldButtons.clear()
  }
}
