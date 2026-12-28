import type { Edge } from './types'

/** Windows virtual-key codes use the same numbering as browser `code` letters/digits. */
const WIN_VK_TO_CODE: Record<number, string> = {
  0x08: 'Backspace',
  0x09: 'Tab',
  0x0d: 'Enter',
  0x13: 'Pause',
  0x14: 'CapsLock',
  0x1b: 'Escape',
  0x20: 'Space',
  0x21: 'PageUp',
  0x22: 'PageDown',
  0x23: 'End',
  0x24: 'Home',
  0x25: 'ArrowLeft',
  0x26: 'ArrowUp',
  0x27: 'ArrowRight',
  0x28: 'ArrowDown',
  0x2c: 'PrintScreen',
  0x2d: 'Insert',
  0x2e: 'Delete',
  0x5b: 'MetaLeft',
  0x5c: 'MetaRight',
  0x5d: 'ContextMenu',
  0x5f: 'Sleep',
  0x60: 'Numpad0',
  0x61: 'Numpad1',
  0x62: 'Numpad2',
  0x63: 'Numpad3',
  0x64: 'Numpad4',
  0x65: 'Numpad5',
  0x66: 'Numpad6',
  0x67: 'Numpad7',
  0x68: 'Numpad8',
  0x69: 'Numpad9',
  0x6a: 'NumpadMultiply',
  0x6b: 'NumpadAdd',
  0x6d: 'NumpadSubtract',
  0x6e: 'NumpadDecimal',
  0x6f: 'NumpadDivide',
  0x70: 'F1',
  0x71: 'F2',
  0x72: 'F3',
  0x73: 'F4',
  0x74: 'F5',
  0x75: 'F6',
  0x76: 'F7',
  0x77: 'F8',
  0x78: 'F9',
  0x79: 'F10',
  0x7a: 'F11',
  0x7b: 'F12',
  0x7c: 'F13',
  0x7d: 'F14',
  0x7e: 'F15',
  0x7f: 'F16',
  0x80: 'F17',
  0x81: 'F18',
  0x82: 'F19',
  0x83: 'F20',
  0x84: 'F21',
  0x85: 'F22',
  0x86: 'F23',
  0x87: 'F24',
  0x90: 'NumLock',
  0x91: 'ScrollLock',
  0xa0: 'ShiftLeft',
  0xa1: 'ShiftRight',
  0xa2: 'ControlLeft',
  0xa3: 'ControlRight',
  0xa4: 'AltLeft',
  0xa5: 'AltRight',
  0xba: 'Semicolon',
  0xbb: 'Equal',
  0xbc: 'Comma',
  0xbd: 'Minus',
  0xbe: 'Period',
  0xbf: 'Slash',
  0xc0: 'Backquote',
  0xdb: 'BracketLeft',
  0xdc: 'Backslash',
  0xdd: 'BracketRight',
  0xde: 'Quote',
}

for (let i = 0; i < 26; i += 1) {
  WIN_VK_TO_CODE[0x41 + i] = `Key${String.fromCharCode(65 + i)}`
}
for (let i = 0; i < 10; i += 1) {
  WIN_VK_TO_CODE[0x30 + i] = `Digit${i}`
}

/** Convert a Win32 low-level hook event into a layout-independent key code. */
export function winEventToCode(vkCode: number, extended = false): string | null {
  if (vkCode === 0x0d && extended) return 'NumpadEnter'
  return WIN_VK_TO_CODE[vkCode] ?? null
}

const WIN_EXTENDED = /^(Arrow|Delete|Insert|Home|End|Page|Meta|ContextMenu|PrintScreen|NumpadEnter|NumpadDivide|NumLock|Volume|Media)/

const CODE_TO_WIN_VK: Record<string, number> = {}
for (const [vk, code] of Object.entries(WIN_VK_TO_CODE)) {
  if (!(code in CODE_TO_WIN_VK)) CODE_TO_WIN_VK[code] = Number(vk)
}
CODE_TO_WIN_VK.NumpadEnter = 0x0d
CODE_TO_WIN_VK.IntlBackslash = 0xe2
CODE_TO_WIN_VK.MetaLeft = 0x5b
CODE_TO_WIN_VK.MetaRight = 0x5c
CODE_TO_WIN_VK.Fn = 0
delete CODE_TO_WIN_VK.Fn

export function codeToWinVk(code: string): { vk: number; extended: boolean } | null {
  const vk = CODE_TO_WIN_VK[code]
  if (vk === undefined) return null
  return { vk, extended: WIN_EXTENDED.test(code) }
}

/** macOS virtual key codes (ANSI layout). */
export const CODE_TO_MAC_KEYCODE: Record<string, number> = {
  KeyA: 0,
  KeyS: 1,
  KeyD: 2,
  KeyF: 3,
  KeyH: 4,
  KeyG: 5,
  KeyZ: 6,
  KeyX: 7,
  KeyC: 8,
  KeyV: 9,
  IntlBackslash: 10,
  KeyB: 11,
  KeyQ: 12,
  KeyW: 13,
  KeyE: 14,
  KeyR: 15,
  KeyY: 16,
  KeyT: 17,
  Digit1: 18,
  Digit2: 19,
  Digit3: 20,
  Digit4: 21,
  Digit6: 22,
  Digit5: 23,
  Equal: 24,
  Digit9: 25,
  Digit7: 26,
  Minus: 27,
  Digit8: 28,
  Digit0: 29,
  BracketRight: 30,
  KeyO: 31,
  KeyU: 32,
  BracketLeft: 33,
  KeyI: 34,
  KeyP: 35,
  Enter: 36,
  KeyL: 37,
  KeyJ: 38,
  Quote: 39,
  KeyK: 40,
  Semicolon: 41,
  Backslash: 42,
  Comma: 43,
  Slash: 44,
  KeyN: 45,
  KeyM: 46,
  Period: 47,
  Tab: 48,
  Space: 49,
  Backquote: 50,
  Backspace: 51,
  MetaRight: 54,
  MetaLeft: 55,
  ShiftLeft: 56,
  CapsLock: 57,
  AltLeft: 58,
  ControlLeft: 59,
  ShiftRight: 60,
  AltRight: 61,
  ControlRight: 62,
  Fn: 63,
  F17: 64,
  NumpadDecimal: 65,
  NumpadMultiply: 67,
  NumpadAdd: 69,
  NumLock: 71,
  NumpadDivide: 75,
  NumpadEnter: 76,
  NumpadSubtract: 78,
  F18: 79,
  F19: 80,
  NumpadEqual: 81,
  Numpad0: 82,
  Numpad1: 83,
  Numpad2: 84,
  Numpad3: 85,
  Numpad4: 86,
  Numpad5: 87,
  Numpad6: 88,
  Numpad7: 89,
  F20: 90,
  Numpad8: 91,
  Numpad9: 92,
  F5: 96,
  F6: 97,
  F7: 98,
  F3: 99,
  F8: 100,
  F9: 101,
  F11: 103,
  F13: 105,
  F16: 106,
  F14: 107,
  F10: 109,
  F12: 111,
  F15: 113,
  Insert: 114,
  Home: 115,
  PageUp: 116,
  Delete: 117,
  F4: 118,
  End: 119,
  F2: 120,
  PageDown: 121,
  F1: 122,
  ArrowLeft: 123,
  ArrowRight: 124,
  ArrowDown: 125,
  ArrowUp: 126,
}

export const MAC_KEYCODE_TO_CODE: Record<number, string> = {}
for (const [code, keycode] of Object.entries(CODE_TO_MAC_KEYCODE)) {
  MAC_KEYCODE_TO_CODE[keycode] = code
}

const MAC_MODIFIER_CODES = new Set([
  'MetaLeft',
  'MetaRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'ControlLeft',
  'ControlRight',
  'CapsLock',
  'Fn',
])

export function isModifierCode(code: string): boolean {
  return MAC_MODIFIER_CODES.has(code)
}

/** Quartz event flags for currently held modifiers. */
export function macFlagsFor(pressed: ReadonlySet<string>, capsLock = false): number {
  let flags = 0
  if (capsLock) flags |= 0x10000
  if (pressed.has('ShiftLeft') || pressed.has('ShiftRight')) flags |= 0x20000
  if (pressed.has('ControlLeft') || pressed.has('ControlRight')) flags |= 0x40000
  if (pressed.has('AltLeft') || pressed.has('AltRight')) flags |= 0x80000
  if (pressed.has('MetaLeft') || pressed.has('MetaRight')) flags |= 0x100000
  if (pressed.has('Fn')) flags |= 0x800000
  return flags
}

export function oppositeEdge(edge: Edge): Edge {
  switch (edge) {
    case 'left':
      return 'right'
    case 'right':
      return 'left'
    case 'top':
      return 'bottom'
    case 'bottom':
      return 'top'
  }
}

export function edgeLabel(edge: Edge): string {
  switch (edge) {
    case 'left':
      return 'left edge'
    case 'right':
      return 'right edge'
    case 'top':
      return 'top edge'
    case 'bottom':
      return 'bottom edge'
  }
}
