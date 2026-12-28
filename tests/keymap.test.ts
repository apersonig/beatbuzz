import { describe, expect, it } from 'vitest'
import {
  CODE_TO_MAC_KEYCODE,
  MAC_KEYCODE_TO_CODE,
  codeToWinVk,
  edgeLabel,
  isModifierCode,
  macFlagsFor,
  oppositeEdge,
  winEventToCode,
} from '../src/shared/keymap'
import { broadcastFor } from '../src/main/network'

describe('Windows key mapping', () => {
  it('maps virtual keys to browser codes', () => {
    expect(winEventToCode(0x41)).toBe('KeyA')
    expect(winEventToCode(0x30)).toBe('Digit0')
    expect(winEventToCode(0xa0)).toBe('ShiftLeft')
    expect(winEventToCode(0xa5)).toBe('AltRight')
    expect(winEventToCode(0x25)).toBe('ArrowLeft')
    expect(winEventToCode(0x0d)).toBe('Enter')
    expect(winEventToCode(0x14)).toBe('CapsLock')
  })

  it('distinguishes NumpadEnter using the extended flag', () => {
    expect(winEventToCode(0x0d, true)).toBe('NumpadEnter')
    expect(winEventToCode(0x0d, false)).toBe('Enter')
  })

  it('maps codes back to virtual keys with the extended flag', () => {
    expect(codeToWinVk('KeyA')).toEqual({ vk: 0x41, extended: false })
    expect(codeToWinVk('NumpadEnter')).toEqual({ vk: 0x0d, extended: true })
    expect(codeToWinVk('ArrowLeft')).toEqual({ vk: 0x25, extended: true })
    expect(codeToWinVk('ControlRight')).toEqual({ vk: 0xa3, extended: false })
    expect(codeToWinVk('Numpad0')).toEqual({ vk: 0x60, extended: false })
    expect(codeToWinVk('CapsLock')).toEqual({ vk: 0x14, extended: false })
    expect(codeToWinVk('NotAKey')).toBeNull()
  })

  it('maps every Mac-originated key to a Windows key except Fn and keypad equals', () => {
    // A Mac controller captures keys as browser codes (CODE_TO_MAC_KEYCODE) and
    // the Windows host injects them with codeToWinVk. Every captured key must
    // resolve, so this test catches gaps between the two tables.
    const notOnWindows = new Set(['Fn', 'NumpadEqual'])
    const missing = Object.keys(CODE_TO_MAC_KEYCODE).filter((code) => !notOnWindows.has(code) && !codeToWinVk(code))
    expect(missing).toEqual([])
  })
})

describe('macOS key mapping', () => {
  it('round-trips every mac keycode', () => {
    for (const [code, keycode] of Object.entries(CODE_TO_MAC_KEYCODE)) {
      expect(MAC_KEYCODE_TO_CODE[keycode]).toBe(code)
    }
  })

  it('has the well-known ANSI keycodes', () => {
    expect(CODE_TO_MAC_KEYCODE.KeyA).toBe(0)
    expect(CODE_TO_MAC_KEYCODE.KeyC).toBe(8)
    expect(CODE_TO_MAC_KEYCODE.Space).toBe(49)
    expect(CODE_TO_MAC_KEYCODE.Enter).toBe(36)
    expect(CODE_TO_MAC_KEYCODE.ControlLeft).toBe(59)
    expect(CODE_TO_MAC_KEYCODE.AltLeft).toBe(58)
    expect(CODE_TO_MAC_KEYCODE.MetaLeft).toBe(55)
    expect(CODE_TO_MAC_KEYCODE.ArrowLeft).toBe(123)
  })

  it('builds Quartz modifier flags', () => {
    expect(macFlagsFor(new Set())).toBe(0)
    expect(macFlagsFor(new Set(['ShiftLeft']))).toBe(0x20000)
    expect(macFlagsFor(new Set(['ControlRight']))).toBe(0x40000)
    expect(macFlagsFor(new Set(['AltRight']))).toBe(0x80000)
    expect(macFlagsFor(new Set(['MetaLeft']))).toBe(0x100000)
    expect(macFlagsFor(new Set(['ShiftLeft', 'AltLeft', 'ControlLeft']), true)).toBe(0x10000 | 0x20000 | 0x40000 | 0x80000)
  })
})

describe('edges and network helpers', () => {
  it('returns the opposite edge and labels', () => {
    expect(oppositeEdge('right')).toBe('left')
    expect(oppositeEdge('left')).toBe('right')
    expect(oppositeEdge('top')).toBe('bottom')
    expect(oppositeEdge('bottom')).toBe('top')
    expect(edgeLabel('left')).toBe('left edge')
    expect(edgeLabel('bottom')).toBe('bottom edge')
  })

  it('recognises modifier codes', () => {
    expect(isModifierCode('MetaRight')).toBe(true)
    expect(isModifierCode('CapsLock')).toBe(true)
    expect(isModifierCode('Space')).toBe(false)
  })

  it('computes subnet broadcast addresses', () => {
    expect(broadcastFor('192.168.1.24', '255.255.255.0')).toBe('192.168.1.255')
    expect(broadcastFor('10.0.5.7', '255.255.0.0')).toBe('10.0.255.255')
    expect(broadcastFor('172.16.4.9', '255.255.252.0')).toBe('172.16.7.255')
  })
})
