import type * as Koffi from 'koffi'
import { codeToWinVk, winEventToCode } from '../../shared/keymap'
import type { Edge, MouseButton, RemoteInputEvent } from '../../shared/types'
import type { Capturable, CaptureCallbacks, DisplayBounds, Injectable } from './native-types'
import { ShortcutTracker } from './shortcut-tracker'

/* ------------------------------ Win32 constants ---------------------------- */

const WH_KEYBOARD_LL = 13
const WH_MOUSE_LL = 14
const WM_KEYDOWN = 0x0100
const WM_KEYUP = 0x0101
const WM_SYSKEYDOWN = 0x0104
const WM_SYSKEYUP = 0x0105
const WM_MOUSEMOVE = 0x0200
const WM_LBUTTONDOWN = 0x0201
const WM_LBUTTONUP = 0x0202
const WM_RBUTTONDOWN = 0x0204
const WM_RBUTTONUP = 0x0205
const WM_MBUTTONDOWN = 0x0207
const WM_MBUTTONUP = 0x0208
const WM_MOUSEWHEEL = 0x020a
const WM_MOUSEHWHEEL = 0x020e
const LLMHF_INJECTED = 0x01
const LLKHF_EXTENDED = 0x01
const LLKHF_INJECTED = 0x10

const SM_CXSCREEN = 0
const SM_CYSCREEN = 1
const SM_XVIRTUALSCREEN = 76
const SM_YVIRTUALSCREEN = 77
const SM_CXVIRTUALSCREEN = 78
const SM_CYVIRTUALSCREEN = 79

const MOUSEEVENTF_MOVE = 0x0001
const MOUSEEVENTF_ABSOLUTE = 0x8000
const MOUSEEVENTF_WHEEL = 0x0800
const MOUSEEVENTF_HWHEEL = 0x1000
const KEYEVENTF_EXTENDEDKEY = 0x0001
const KEYEVENTF_KEYUP = 0x0002

const MOUSE_FLAGS: Record<MouseButton, { down: number; up: number }> = {
  left: { down: 0x0002, up: 0x0004 },
  right: { down: 0x0008, up: 0x0010 },
  middle: { down: 0x0020, up: 0x0040 },
}

interface PointInfo {
  x: number
  y: number
}

interface MouseHookInfo {
  pt: PointInfo
  mouseData: number
  flags: number
  time: number
  dwExtraInfo: number
}

interface KeyboardHookInfo {
  vkCode: number
  scanCode: number
  flags: number
  time: number
  dwExtraInfo: number
}

interface KoffiFn {
  (...args: unknown[]): unknown
}

interface WindowsApi {
  CallNextHookEx: KoffiFn
  SetWindowsHookExW: KoffiFn
  UnhookWindowsHookEx: KoffiFn
  GetModuleHandleW: KoffiFn
  SendInput: KoffiFn
  SetCursorPos: KoffiFn
  GetSystemMetrics: KoffiFn
  MapVirtualKeyW: KoffiFn
  ShowCursor: KoffiFn
  GetLastError: KoffiFn
  inputSize: number
  hookProcType: ReturnType<typeof koffiPointer>
  koffi: typeof Koffi
}

function koffiPointer(type: unknown): unknown {
  return type
}

let cached: WindowsApi | null = null

function loadWindowsApi(): WindowsApi {
  if (cached) return cached
  // Required lazily so Linux/macOS can import this module without user32.dll.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi') as typeof Koffi
  const user32 = koffi.load('user32.dll')
  const kernel32 = koffi.load('kernel32.dll')

  const POINT = koffi.struct('DriftPoint', { x: 'int32', y: 'int32' })
  koffi.struct('DriftMsll', {
    pt: POINT,
    mouseData: 'uint32',
    flags: 'uint32',
    time: 'uint32',
    dwExtraInfo: 'uintptr',
  })
  koffi.struct('DriftKbd', {
    vkCode: 'uint32',
    scanCode: 'uint32',
    flags: 'uint32',
    time: 'uint32',
    dwExtraInfo: 'uintptr',
  })
  const MOUSEINPUT = koffi.struct('DriftMouseInput', {
    dx: 'int32',
    dy: 'int32',
    mouseData: 'uint32',
    dwFlags: 'uint32',
    time: 'uint32',
    dwExtraInfo: 'uintptr',
  })
  const KEYBDINPUT = koffi.struct('DriftKeyInput', {
    wVk: 'uint16',
    wScan: 'uint16',
    dwFlags: 'uint32',
    time: 'uint32',
    dwExtraInfo: 'uintptr',
  })
  const HARDWAREINPUT = koffi.struct('DriftHardwareInput', {
    uMsg: 'uint32',
    wParamL: 'uint16',
    wParamH: 'uint16',
  })
  const INPUT = koffi.struct('DriftInput', {
    type: 'uint32',
    u: koffi.union('DriftInputUnion', { mi: MOUSEINPUT, ki: KEYBDINPUT, hi: HARDWAREINPUT }),
  })
  const HOOKPROC = koffi.proto('intptr __stdcall DriftHookProc(int nCode, uintptr wParam, intptr lParam)')

  cached = {
    koffi,
    hookProcType: koffi.pointer(HOOKPROC) as unknown,
    inputSize: koffi.sizeof(INPUT),
    CallNextHookEx: user32.func('intptr __stdcall CallNextHookEx(void *hhk, int nCode, uintptr wParam, intptr lParam)') as unknown as KoffiFn,
    SetWindowsHookExW: user32.func('void * __stdcall SetWindowsHookExW(int idHook, DriftHookProc *lpfn, void *hMod, uint32 dwThreadId)') as unknown as KoffiFn,
    UnhookWindowsHookEx: user32.func('int __stdcall UnhookWindowsHookEx(void *hhk)') as unknown as KoffiFn,
    GetModuleHandleW: kernel32.func('void * __stdcall GetModuleHandleW(str16 lpModuleName)') as unknown as KoffiFn,
    SendInput: user32.func('uint32 __stdcall SendInput(uint32 cInputs, _In_ DriftInput *pInputs, int cbSize)') as unknown as KoffiFn,
    SetCursorPos: user32.func('int __stdcall SetCursorPos(int X, int Y)') as unknown as KoffiFn,
    GetSystemMetrics: user32.func('int __stdcall GetSystemMetrics(int nIndex)') as unknown as KoffiFn,
    MapVirtualKeyW: user32.func('uint32 __stdcall MapVirtualKeyW(uint32 uCode, uint32 uMapType)') as unknown as KoffiFn,
    ShowCursor: user32.func('int __stdcall ShowCursor(int bShow)') as unknown as KoffiFn,
    GetLastError: kernel32.func('uint32 __stdcall GetLastError()') as unknown as KoffiFn,
  }
  return cached
}

function signed16(value: number): number {
  const n = value & 0xffff
  return n >= 0x8000 ? n - 0x10000 : n
}

/* ----------------------------- Remote injection ---------------------------- */

class WindowsInjector implements Injectable {
  readonly supported = true
  private api: WindowsApi | null = null
  private loadError: string | null = null

  constructor() {
    try {
      this.api = loadWindowsApi()
    } catch (error) {
      this.loadError = error instanceof Error ? error.message : String(error)
    }
  }

  unavailableReason(): string | null {
    return this.api ? null : `Windows input is unavailable: ${this.loadError ?? 'user32.dll did not load'}`
  }

  getBounds(): DisplayBounds {
    const api = this.requireApi()
    return {
      x: 0,
      y: 0,
      width: Number(api.GetSystemMetrics(SM_CXSCREEN)) || 1920,
      height: Number(api.GetSystemMetrics(SM_CYSCREEN)) || 1080,
    }
  }

  private requireApi(): WindowsApi {
    if (!this.api) throw new Error(this.loadError ?? 'Windows input is unavailable')
    return this.api
  }

  private sendMouse(flags: number, dx = 0, dy = 0, mouseData = 0): void {
    const api = this.requireApi()
    api.SendInput(
      1,
      { type: 0, u: { mi: { dx, dy, mouseData, dwFlags: flags, time: 0, dwExtraInfo: 0 } } },
      api.inputSize,
    )
  }

  moveTo(x: number, y: number): void {
    const api = this.requireApi()
    const width = Math.max(2, Number(api.GetSystemMetrics(SM_CXSCREEN)))
    const height = Math.max(2, Number(api.GetSystemMetrics(SM_CYSCREEN)))
    const nx = Math.round((Math.max(0, Math.min(width - 1, x)) * 65535) / (width - 1))
    const ny = Math.round((Math.max(0, Math.min(height - 1, y)) * 65535) / (height - 1))
    this.sendMouse(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, nx, ny)
  }

  button(button: MouseButton, action: 'down' | 'up', _x: number, _y: number): void {
    this.sendMouse(MOUSE_FLAGS[button][action])
  }

  wheel(deltaX: number, deltaY: number): void {
    if (deltaY !== 0) {
      this.sendMouse(MOUSEEVENTF_WHEEL, 0, 0, (Math.round(deltaY * 120) >>> 0) & 0xffffffff)
    }
    if (deltaX !== 0) {
      this.sendMouse(MOUSEEVENTF_HWHEEL, 0, 0, (Math.round(deltaX * 120) >>> 0) & 0xffffffff)
    }
  }

  key(code: string, action: 'down' | 'up'): void {
    const api = this.requireApi()
    const mapped = codeToWinVk(code)
    if (!mapped) return
    const scan = Number(api.MapVirtualKeyW(mapped.vk, 0)) & 0xff
    const flags =
      (mapped.extended ? KEYEVENTF_EXTENDEDKEY : 0) | (action === 'up' ? KEYEVENTF_KEYUP : 0)
    api.SendInput(
      1,
      { type: 1, u: { ki: { wVk: mapped.vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } },
      api.inputSize,
    )
  }

  releaseAll(heldKeys: Iterable<string>, heldButtons: Iterable<MouseButton>): void {
    for (const button of heldButtons) this.sendMouse(MOUSE_FLAGS[button].up)
    for (const code of heldKeys) this.key(code, 'up')
  }

  dispose(): void {
    // No handles to close.
  }
}

/* ----------------------------- Local input hooks --------------------------- */

export class WindowsCapture implements Capturable {
  readonly supported = true
  private api: WindowsApi | null = null
  private mouseHook: unknown = null
  private keyboardHook: unknown = null
  private mouseCb: bigint | null = null
  private keyboardCb: bigint | null = null
  private armedEdge: Edge | null = null
  private captured = false
  private cursorHidden = false
  private readonly tracker = new ShortcutTracker()
  private bounds = { x: 0, y: 0, width: 1920, height: 1080 }
  private center = { x: 960, y: 540 }

  constructor(private readonly callbacks: CaptureCallbacks) {}

  isRunning(): boolean {
    return this.mouseHook !== null && this.keyboardHook !== null
  }

  start(): string | null {
    if (this.isRunning()) return null
    try {
      const api = loadWindowsApi()
      this.api = api
      const moduleHandle = api.GetModuleHandleW(null)
      const mouseCb = api.koffi.register((code: number, wParam: number | bigint, lParam: bigint | null) => {
        try {
          return this.onMouse(code, wParam, lParam)
        } catch (error) {
          console.error('[drift] mouse hook error', error)
          return this.nextHook(code, wParam, lParam)
        }
      }, api.hookProcType as never)
      const keyboardCb = api.koffi.register((code: number, wParam: number | bigint, lParam: bigint | null) => {
        try {
          return this.onKeyboard(code, wParam, lParam)
        } catch (error) {
          console.error('[drift] keyboard hook error', error)
          return this.nextHook(code, wParam, lParam)
        }
      }, api.hookProcType as never)

      const mouseHook = api.SetWindowsHookExW(WH_MOUSE_LL, mouseCb, moduleHandle, 0)
      if (!mouseHook) {
        const err = Number(api.GetLastError())
        api.koffi.unregister(mouseCb)
        api.koffi.unregister(keyboardCb)
        return `Could not start the mouse hook (Windows error ${err}).`
      }
      const keyboardHook = api.SetWindowsHookExW(WH_KEYBOARD_LL, keyboardCb, moduleHandle, 0)
      if (!keyboardHook) {
        const err = Number(api.GetLastError())
        api.UnhookWindowsHookEx(mouseHook)
        api.koffi.unregister(mouseCb)
        api.koffi.unregister(keyboardCb)
        return `Could not start the keyboard hook (Windows error ${err}).`
      }
      this.mouseHook = mouseHook
      this.keyboardHook = keyboardHook
      this.mouseCb = mouseCb
      this.keyboardCb = keyboardCb
      this.refreshMetrics()
      return null
    } catch (error) {
      this.stop()
      return error instanceof Error ? error.message : String(error)
    }
  }

  stop(): void {
    const api = this.api
    if (!api) return
    if (this.mouseHook) {
      try {
        api.UnhookWindowsHookEx(this.mouseHook)
      } catch {
        // ignore
      }
    }
    if (this.keyboardHook) {
      try {
        api.UnhookWindowsHookEx(this.keyboardHook)
      } catch {
        // ignore
      }
    }
    if (this.mouseCb !== null) {
      try {
        api.koffi.unregister(this.mouseCb)
      } catch {
        // ignore
      }
    }
    if (this.keyboardCb !== null) {
      try {
        api.koffi.unregister(this.keyboardCb)
      } catch {
        // ignore
      }
    }
    this.mouseHook = null
    this.keyboardHook = null
    this.mouseCb = null
    this.keyboardCb = null
    this.setCursorHidden(false)
  }

  dispose(): void {
    this.stop()
  }

  setArmed(edge: Edge | null): void {
    this.armedEdge = edge
    if (edge) this.refreshMetrics()
  }

  setCaptured(captured: boolean): void {
    if (this.captured === captured) return
    this.captured = captured
    this.tracker.resetCapture()
    if (captured) {
      this.refreshMetrics()
      this.setCursorHidden(true)
      this.warpToCenter()
    } else {
      this.setCursorHidden(false)
      this.warpToReturnEdge()
    }
  }

  /** Put the cursor just inside the edge the user used to leave this screen. */
  private warpToReturnEdge(): void {
    const api = this.api
    const edge = this.armedEdge
    if (!api || !edge) return
    const { x, y, width, height } = this.bounds
    const inset = 10
    let point = { x: this.center.x, y: this.center.y }
    if (edge === 'right') point = { x: x + width - 1 - inset, y: this.center.y }
    else if (edge === 'left') point = { x: x + inset, y: this.center.y }
    else if (edge === 'top') point = { x: this.center.x, y: y + inset }
    else point = { x: this.center.x, y: y + height - 1 - inset }
    try {
      api.SetCursorPos(point.x, point.y)
    } catch {
      // cosmetic
    }
  }

  setCursorHidden(hidden: boolean): void {
    const api = this.api
    if (!api) return
    if (hidden === this.cursorHidden) return
    this.cursorHidden = hidden
    try {
      if (hidden) {
        let guard = 0
        while (Number(api.ShowCursor(0)) >= 0 && guard < 32) guard += 1
      } else {
        let guard = 0
        while (Number(api.ShowCursor(1)) < 0 && guard < 32) guard += 1
      }
    } catch {
      // Hiding is cosmetic. Never let it break control.
    }
  }

  private refreshMetrics(): void {
    const api = this.api ?? (this.api = loadWindowsApi())
    let x = Number(api.GetSystemMetrics(SM_XVIRTUALSCREEN))
    let y = Number(api.GetSystemMetrics(SM_YVIRTUALSCREEN))
    let width = Number(api.GetSystemMetrics(SM_CXVIRTUALSCREEN))
    let height = Number(api.GetSystemMetrics(SM_CYVIRTUALSCREEN))
    if (!Number.isFinite(width) || width < 2 || !Number.isFinite(height) || height < 2) {
      x = 0
      y = 0
      width = Math.max(2, Number(api.GetSystemMetrics(SM_CXSCREEN)) || 1920)
      height = Math.max(2, Number(api.GetSystemMetrics(SM_CYSCREEN)) || 1080)
    }
    this.bounds = { x, y, width, height }
    this.center = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
  }

  private nextHook(code: number, wParam: number | bigint, lParam: bigint | null): number | bigint {
    const api = this.api
    if (!api) return 0
    return api.CallNextHookEx(null, code, wParam, lParam) as number | bigint
  }

  private warpToCenter(): void {
    const api = this.api
    if (!api) return
    api.SetCursorPos(this.center.x, this.center.y)
  }

  private onMouse(code: number, wParam: number | bigint, lParam: bigint | null): number | bigint {
    const api = this.api
    if (!api || code < 0 || lParam === null) return this.nextHook(code, wParam, lParam)
    const info = api.koffi.decode(lParam, 'DriftMsll') as MouseHookInfo
    if (info.flags & LLMHF_INJECTED) return this.nextHook(code, wParam, lParam)

    const msg = Number(wParam)

    if (this.captured) {
      if (msg === WM_MOUSEMOVE || msg === WM_LBUTTONDOWN || msg === WM_LBUTTONUP || msg === WM_RBUTTONDOWN || msg === WM_RBUTTONUP || msg === WM_MBUTTONDOWN || msg === WM_MBUTTONUP) {
        // The low-level hook sees the would-be cursor position before Windows applies it.
        // Blocking the event and snapping back to the centre turns absolute cursor motion
        // into clean relative deltas without a visible local pointer.
        const dx = info.pt.x - this.center.x
        const dy = info.pt.y - this.center.y
        if (dx !== 0 || dy !== 0) {
          this.callbacks.onInput({ type: 'move', dx, dy })
          this.warpToCenter()
        }
        let button: MouseButton | null = null
        let action: 'down' | 'up' | null = null
        if (msg === WM_LBUTTONDOWN) [button, action] = ['left', 'down']
        else if (msg === WM_LBUTTONUP) [button, action] = ['left', 'up']
        else if (msg === WM_RBUTTONDOWN) [button, action] = ['right', 'down']
        else if (msg === WM_RBUTTONUP) [button, action] = ['right', 'up']
        else if (msg === WM_MBUTTONDOWN) [button, action] = ['middle', 'down']
        else if (msg === WM_MBUTTONUP) [button, action] = ['middle', 'up']
        if (button && action) this.callbacks.onInput({ type: 'button', button, action })
        return 1
      }
      if (msg === WM_MOUSEWHEEL || msg === WM_MOUSEHWHEEL) {
        const delta = signed16((info.mouseData >>> 16) & 0xffff) / 120
        if (msg === WM_MOUSEWHEEL) {
          this.callbacks.onInput({ type: 'wheel', deltaX: 0, deltaY: delta })
        } else {
          this.callbacks.onInput({ type: 'wheel', deltaX: delta, deltaY: 0 })
        }
        this.warpToCenter()
        return 1
      }
      // Other mouse messages (extra buttons, tilt) stay local while captured.
      return 1
    }

    if (msg === WM_MOUSEMOVE && this.armedEdge) {
      const edge = this.armedEdge
      const { x, y, width, height } = this.bounds
      const xNorm = (info.pt.x - x) / Math.max(1, width - 1)
      const yNorm = (info.pt.y - y) / Math.max(1, height - 1)
      const atEdge =
        (edge === 'left' && info.pt.x <= x) ||
        (edge === 'right' && info.pt.x >= x + width - 1) ||
        (edge === 'top' && info.pt.y <= y) ||
        (edge === 'bottom' && info.pt.y >= y + height - 1)
      if (atEdge) {
        this.callbacks.onEnter(edge, clamp01(xNorm), clamp01(yNorm))
        if (this.captured) {
          // Entry was accepted. Swallow the edge event so the local pointer never
          // visibly jumps, and centre the hidden pointer for relative motion.
          this.warpToCenter()
          return 1
        }
      }
    }
    return this.nextHook(code, wParam, lParam)
  }

  private onKeyboard(code: number, wParam: number | bigint, lParam: bigint | null): number | bigint {
    const api = this.api
    if (!api || code < 0 || lParam === null) return this.nextHook(code, wParam, lParam)
    const info = api.koffi.decode(lParam, 'DriftKbd') as KeyboardHookInfo
    if (info.flags & LLKHF_INJECTED) return this.nextHook(code, wParam, lParam)
    const msg = Number(wParam)
    const action: 'down' | 'up' | null =
      msg === WM_KEYDOWN || msg === WM_SYSKEYDOWN ? 'down' : msg === WM_KEYUP || msg === WM_SYSKEYUP ? 'up' : null
    if (!action) return this.nextHook(code, wParam, lParam)

    const keyCode = winEventToCode(info.vkCode, Boolean(info.flags & LLKHF_EXTENDED))
    if (!keyCode) {
      // Unknown keys are still swallowed while remote so they cannot act locally.
      return this.captured ? 1 : this.nextHook(code, wParam, lParam)
    }
    const result = this.tracker.handle(keyCode, action, this.captured)
    if (result.hotkey) this.callbacks.onHotkey(result.hotkey)
    if (result.suppress) {
      if (this.captured && !result.hotkey) {
        const ev: RemoteInputEvent = { type: 'key', code: keyCode, action }
        this.callbacks.onInput(ev)
      }
      return 1
    }
    return this.nextHook(code, wParam, lParam)
  }
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

export function createWindowsInjector(): Injectable {
  return new WindowsInjector()
}

export function createWindowsCapture(callbacks: CaptureCallbacks): Capturable {
  return new WindowsCapture(callbacks)
}
