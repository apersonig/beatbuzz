import { describe, expect, it } from 'vitest'
import { TargetController } from '../src/main/input/target-controller'
import type { DisplayBounds, Injectable } from '../src/main/input/native-types'
import type { MouseButton, RemoteInputEvent } from '../src/shared/types'

class FakeInjector implements Injectable {
  readonly supported = true
  reason: string | null = null
  bounds: DisplayBounds = { x: 0, y: 0, width: 1000, height: 500 }
  moves: Array<[number, number]> = []
  buttons: Array<[MouseButton, 'down' | 'up', number, number]> = []
  wheels: Array<[number, number]> = []
  keys: Array<[string, 'down' | 'up']> = []
  releasedKeys: string[][] = []
  releasedButtons: MouseButton[][] = []

  unavailableReason(): string | null {
    return this.reason
  }
  getBounds(): DisplayBounds {
    return this.bounds
  }
  moveTo(x: number, y: number): void {
    this.moves.push([x, y])
  }
  button(button: MouseButton, action: 'down' | 'up', x: number, y: number): void {
    this.buttons.push([button, action, x, y])
  }
  wheel(deltaX: number, deltaY: number): void {
    this.wheels.push([deltaX, deltaY])
  }
  key(code: string, action: 'down' | 'up'): void {
    this.keys.push([code, action])
  }
  releaseAll(heldKeys: Iterable<string>, heldButtons: Iterable<MouseButton>): void {
    this.releasedKeys.push([...heldKeys])
    this.releasedButtons.push([...heldButtons])
  }
  dispose(): void {}
}

function setup() {
  const injector = new FakeInjector()
  const controller = new TargetController(injector)
  return { injector, controller }
}

describe('TargetController.start', () => {
  it('fails with the injector reason when input cannot be injected', () => {
    const { injector, controller } = setup()
    injector.reason = 'Accessibility permission is needed.'
    expect(controller.start({ edge: 'right', y: 0.5 })).toBe('Accessibility permission is needed.')
    expect(controller.isActive()).toBe(false)
  })

  it('maps a right-edge entry to the left side of the Mac, aligned by height', () => {
    const { injector, controller } = setup()
    expect(controller.start({ edge: 'right', y: 0.25 })).toBeNull()
    expect(controller.isActive()).toBe(true)
    // Entry inset 28 px from the left; vertical position 0.25 of 499.
    expect(injector.moves[0]).toEqual([28, 125])
  })

  it('maps a left-edge entry to the right side', () => {
    const { injector, controller } = setup()
    expect(controller.start({ edge: 'left', y: 0.5 })).toBeNull()
    expect(injector.moves[0][0]).toBe(1000 - 1 - 28)
  })

  it('maps top/bottom entries to the bottom/top edge, aligned along the width', () => {
    const top = setup()
    expect(top.controller.start({ edge: 'top', y: 0.3 })).toBeNull()
    expect(top.injector.moves[0][1]).toBe(500 - 1 - 28)
    expect(top.injector.moves[0][0]).toBe(300)

    const bottom = setup()
    expect(bottom.controller.start({ edge: 'bottom', y: 0.7 })).toBeNull()
    expect(bottom.injector.moves[0][1]).toBe(28)
    expect(bottom.injector.moves[0][0]).toBe(699)
  })
})

describe('TargetController.apply', () => {
  it('moves relatively and clamps to the screen', () => {
    const { injector, controller } = setup()
    controller.start({ edge: 'right', y: 0.5 })
    injector.moves.length = 0
    expect(controller.apply({ type: 'move', dx: 40, dy: -10 })).toBe('none')
    const [x, y] = injector.moves[0]
    expect(x).toBe(68)
    expect(y).toBe(240)
  })

  it('returns when the pointer is pushed into the facing edge', () => {
    const { controller } = setup()
    controller.start({ edge: 'right', y: 0.5 }) // remote pointer starts at x=28, facing left edge
    expect(controller.apply({ type: 'move', dx: -20, dy: 0 })).toBe('none')
    expect(controller.isActive()).toBe(true)
    expect(controller.apply({ type: 'move', dx: -20, dy: 0 })).toBe('returned')
    expect(controller.isActive()).toBe(false)
  })

  it('does not return when moving away or along the other edges', () => {
    const { controller } = setup()
    controller.start({ edge: 'right', y: 0.5 })
    expect(controller.apply({ type: 'move', dx: 5, dy: 0 })).toBe('none')
    expect(controller.apply({ type: 'move', dx: -5, dy: 0 })).toBe('none')
    expect(controller.isActive()).toBe(true)
  })

  it('needs a push across the entry inset to return, and zero deltas never return', () => {
    const { controller } = setup()
    controller.start({ edge: 'right', y: 0.5 }) // x=28 on the left edge
    expect(controller.apply({ type: 'move', dx: 0, dy: 0 })).toBe('none')
    expect(controller.apply({ type: 'move', dx: 5, dy: 0 })).toBe('none') // x=33
    expect(controller.apply({ type: 'move', dx: -5, dy: 0 })).toBe('none') // back to x=28
    expect(controller.apply({ type: 'move', dx: 0, dy: 0 })).toBe('none')
    expect(controller.isActive()).toBe(true)
    expect(controller.apply({ type: 'move', dx: -28, dy: 0 })).toBe('returned')
    expect(controller.isActive()).toBe(false)
  })

  it('returns from the right edge when entered from the left', () => {
    const { controller } = setup()
    controller.start({ edge: 'left', y: 0.5 }) // x=971, facing the right edge
    expect(controller.apply({ type: 'move', dx: 27, dy: 0 })).toBe('none') // x=998
    expect(controller.apply({ type: 'move', dx: 2, dy: 0 })).toBe('returned')
  })

  it('returns from the bottom edge when entered from the top', () => {
    const { controller } = setup()
    controller.start({ edge: 'top', y: 0.5 }) // y=471, facing the bottom edge
    expect(controller.apply({ type: 'move', dx: 0, dy: 27 })).toBe('none') // y=498
    expect(controller.apply({ type: 'move', dx: 0, dy: 2 })).toBe('returned')
  })

  it('returns from the top edge when entered from the bottom', () => {
    const { controller } = setup()
    controller.start({ edge: 'bottom', y: 0.5 }) // y=28, facing the top edge
    expect(controller.apply({ type: 'move', dx: 0, dy: -27 })).toBe('none') // y=1
    expect(controller.apply({ type: 'move', dx: 0, dy: -2 })).toBe('returned')
  })

  it('forwards buttons, wheel and keys and releases held input on end', () => {
    const { injector, controller } = setup()
    controller.start({ edge: 'right', y: 0.5 })
    const keyDown: RemoteInputEvent = { type: 'key', code: 'ShiftLeft', action: 'down' }
    controller.apply(keyDown)
    controller.apply({ type: 'key', code: 'KeyA', action: 'down' })
    controller.apply({ type: 'button', button: 'left', action: 'down' })
    controller.apply({ type: 'wheel', deltaX: 1, deltaY: -2 })
    controller.apply({ type: 'key', code: 'KeyA', action: 'up' })
    controller.apply({ type: 'button', button: 'left', action: 'up' })

    expect(injector.keys).toEqual([
      ['ShiftLeft', 'down'],
      ['KeyA', 'down'],
      ['KeyA', 'up'],
    ])
    expect(injector.buttons[0].slice(0, 2)).toEqual(['left', 'down'])
    expect(injector.wheels).toEqual([[1, -2]])

    controller.apply({ type: 'key', code: 'ControlLeft', action: 'down' })
    controller.end()
    expect(controller.isActive()).toBe(false)
    expect(injector.releasedKeys).toEqual([['ShiftLeft', 'ControlLeft']])
    expect(injector.releasedButtons).toEqual([[]])
  })

  it('ignores input when inactive', () => {
    const { injector, controller } = setup()
    expect(controller.apply({ type: 'key', code: 'KeyA', action: 'down' })).toBe('none')
    expect(injector.keys).toEqual([])
    controller.end() // no-op
    expect(injector.releasedKeys).toEqual([])
  })
})
