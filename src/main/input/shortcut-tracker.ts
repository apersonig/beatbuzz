import { isModifierCode } from '../../shared/keymap'

export type HotkeyAction = 'release' | 'grow' | 'shrink'

/**
 * Watches the physical modifier state and recognises the KVM control shortcuts:
 *   Ctrl/⌃ + Alt/⌥ + Space  -> release control
 *   Ctrl/⌃ + Alt/⌥ + = / +  -> grow preview
 *   Ctrl/⌃ + Alt/⌥ + - / _  -> shrink preview
 *
 * It runs on every key event, including while idle, so modifier state is already
 * correct when capture begins.
 */
export class ShortcutTracker {
  private readonly pressed = new Set<string>()
  private readonly swallowed = new Set<string>()

  resetCapture(): void {
    this.swallowed.clear()
  }

  /**
   * @returns `suppress` is true when this event must not reach the local OS or
   * the remote Mac. `hotkey` is set on the initial key-down of a shortcut.
   */
  handle(code: string, action: 'down' | 'up', captured: boolean): { suppress: boolean; hotkey: HotkeyAction | null } {
    if (action === 'up') {
      this.pressed.delete(code)
      if (this.swallowed.delete(code)) return { suppress: true, hotkey: null }
      return { suppress: false, hotkey: null }
    }

    const alreadyPressed = this.pressed.has(code)
    this.pressed.add(code)

    if (!captured || alreadyPressed) return { suppress: captured, hotkey: null }

    const ctrl = this.pressed.has('ControlLeft') || this.pressed.has('ControlRight')
    const alt = this.pressed.has('AltLeft') || this.pressed.has('AltRight')
    if (!ctrl || !alt) return { suppress: captured, hotkey: null }

    let hotkey: HotkeyAction | null = null
    if (code === 'Space') hotkey = 'release'
    else if (code === 'Equal' || code === 'NumpadAdd') hotkey = 'grow'
    else if (code === 'Minus' || code === 'NumpadSubtract') hotkey = 'shrink'

    if (hotkey) {
      this.swallowed.add(code)
      return { suppress: true, hotkey }
    }
    return { suppress: captured, hotkey: null }
  }

  /** Drop a queued key-up after capture stops, without affecting modifier state. */
  isSwallowed(code: string): boolean {
    return this.swallowed.has(code)
  }

  /** Keys physically held right now (modifiers included). */
  heldCodes(): string[] {
    return [...this.pressed]
  }

  clear(): void {
    this.pressed.clear()
    this.swallowed.clear()
  }

  isModifier(code: string): boolean {
    return isModifierCode(code)
  }
}
