import { describe, expect, it } from 'vitest'
import { ShortcutTracker } from '../src/main/input/shortcut-tracker'

function press(tracker: ShortcutTracker, code: string, captured: boolean) {
  return tracker.handle(code, 'down', captured)
}
function release(tracker: ShortcutTracker, code: string, captured: boolean) {
  return tracker.handle(code, 'up', captured)
}

describe('ShortcutTracker', () => {
  it('fires release on Ctrl+Alt+Space while captured and swallows the key', () => {
    const tracker = new ShortcutTracker()
    expect(press(tracker, 'ControlLeft', true)).toEqual({ suppress: true, hotkey: null })
    expect(press(tracker, 'AltLeft', true)).toEqual({ suppress: true, hotkey: null })
    expect(press(tracker, 'Space', true)).toEqual({ suppress: true, hotkey: 'release' })
    expect(release(tracker, 'Space', false)).toEqual({ suppress: true, hotkey: null })
    expect(tracker.isSwallowed('Space')).toBe(false)
  })

  it('supports ControlRight and AltRight, and either =/+ key', () => {
    const tracker = new ShortcutTracker()
    press(tracker, 'ControlRight', true)
    press(tracker, 'AltRight', true)
    expect(press(tracker, 'Equal', true).hotkey).toBe('grow')
    expect(release(tracker, 'Equal', true)).toEqual({ suppress: true, hotkey: null })
    expect(press(tracker, 'NumpadAdd', true).hotkey).toBe('grow')
    expect(release(tracker, 'NumpadAdd', true)).toEqual({ suppress: true, hotkey: null })
    expect(press(tracker, 'Minus', true).hotkey).toBe('shrink')
    expect(release(tracker, 'Minus', true)).toEqual({ suppress: true, hotkey: null })
    expect(press(tracker, 'NumpadSubtract', true).hotkey).toBe('shrink')
  })

  it('does not trigger hotkeys while idle or without both modifiers', () => {
    const idle = new ShortcutTracker()
    press(idle, 'ControlLeft', false)
    press(idle, 'AltLeft', false)
    expect(press(idle, 'Space', false)).toEqual({ suppress: false, hotkey: null })

    const partial = new ShortcutTracker()
    press(partial, 'ControlLeft', true)
    expect(press(partial, 'Space', true)).toEqual({ suppress: true, hotkey: null })
    expect(press(partial, 'AltLeft', true)).toEqual({ suppress: true, hotkey: null })
    // Pressing Space again (auto-repeat) must not re-trigger.
    expect(press(partial, 'Space', true)).toEqual({ suppress: true, hotkey: null })
  })

  it('tracks modifier state across capture changes', () => {
    const tracker = new ShortcutTracker()
    press(tracker, 'ControlLeft', false)
    press(tracker, 'AltLeft', false)
    tracker.resetCapture()
    // Modifiers were already held when capture started, so Space still fires.
    expect(press(tracker, 'Space', true)).toEqual({ suppress: true, hotkey: 'release' })
  })

  it('passes key-ups that were never swallowed and keeps physical state current', () => {
    const tracker = new ShortcutTracker()
    expect(release(tracker, 'KeyA', false)).toEqual({ suppress: false, hotkey: null })
    press(tracker, 'KeyA', true)
    expect(tracker.heldCodes()).toContain('KeyA')
    expect(release(tracker, 'KeyA', false)).toEqual({ suppress: false, hotkey: null })
    expect(tracker.heldCodes()).not.toContain('KeyA')
    expect(tracker.isModifier('ShiftLeft')).toBe(true)
    expect(tracker.isModifier('KeyA')).toBe(false)
    tracker.clear()
    expect(tracker.heldCodes()).toEqual([])
  })
})
