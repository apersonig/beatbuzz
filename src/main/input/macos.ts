import type * as Koffi from 'koffi'
import { CODE_TO_MAC_KEYCODE, MAC_KEYCODE_TO_CODE, macFlagsFor } from '../../shared/keymap'
import type { Edge, MouseButton, RemoteInputEvent } from '../../shared/types'
import type { Capturable, CaptureCallbacks, DisplayBounds, Injectable } from './native-types'
import { ShortcutTracker } from './shortcut-tracker'

/* ------------------------------ Quartz constants --------------------------- */

const KCG_HID_EVENT_TAP = 0
const KCG_HEAD_INSERT_EVENT_TAP = 0
const KCG_EVENT_TAP_OPTION_DEFAULT = 0

const EVT_LEFT_DOWN = 1
const EVT_LEFT_UP = 2
const EVT_RIGHT_DOWN = 3
const EVT_RIGHT_UP = 4
const EVT_MOUSE_MOVED = 5
const EVT_LEFT_DRAGGED = 6
const EVT_RIGHT_DRAGGED = 7
const EVT_KEY_DOWN = 10
const EVT_KEY_UP = 11
const EVT_FLAGS_CHANGED = 12
const EVT_SCROLL_WHEEL = 22
const EVT_OTHER_DOWN = 25
const EVT_OTHER_UP = 26
const EVT_OTHER_DRAGGED = 27
const EVT_TAP_DISABLED_BY_TIMEOUT = 0xfffffffe
const EVT_TAP_DISABLED_BY_USER_INPUT = 0xffffffff

const FIELD_CLICK_STATE = 1
const FIELD_MOUSE_BUTTON_NUMBER = 3
const FIELD_DELTA_X = 4
const FIELD_DELTA_Y = 5
const FIELD_KEYBOARD_KEYCODE = 9
const FIELD_SCROLL_DELTA_AXIS_1 = 11
const FIELD_SCROLL_DELTA_AXIS_2 = 12

const CAPTURE_EVENT_TYPES = [
  EVT_LEFT_DOWN,
  EVT_LEFT_UP,
  EVT_RIGHT_DOWN,
  EVT_RIGHT_UP,
  EVT_MOUSE_MOVED,
  EVT_LEFT_DRAGGED,
  EVT_RIGHT_DRAGGED,
  EVT_KEY_DOWN,
  EVT_KEY_UP,
  EVT_FLAGS_CHANGED,
  EVT_SCROLL_WHEEL,
  EVT_OTHER_DOWN,
  EVT_OTHER_UP,
  EVT_OTHER_DRAGGED,
]

interface CGPoint {
  x: number
  y: number
}

interface CGSize {
  width: number
  height: number
}

interface CGRect {
  origin: CGPoint
  size: CGSize
}

interface KoffiFn {
  (...args: unknown[]): unknown
}

interface MacApi {
  koffi: typeof Koffi
  tapCallbackType: unknown
  AXIsProcessTrusted: KoffiFn
  CGEventCreate: KoffiFn
  CGEventCreateMouseEvent: KoffiFn
  CGEventCreateKeyboardEvent: KoffiFn
  CGEventCreateScrollWheelEvent: KoffiFn
  CGEventPost: KoffiFn
  CGEventSetFlags: KoffiFn
  CGEventGetFlags: KoffiFn
  CGEventSetIntegerValueField: KoffiFn
  CGEventGetIntegerValueField: KoffiFn
  CGEventGetLocation: KoffiFn
  CGEventSourceCreate: KoffiFn
  CGEventTapCreate: KoffiFn
  CGEventTapEnable: KoffiFn
  CGWarpMouseCursorPosition: KoffiFn
  CGDisplayHideCursor: KoffiFn
  CGDisplayShowCursor: KoffiFn
  CGMainDisplayID: KoffiFn
  CGDisplayBounds: KoffiFn
  CFMachPortCreateRunLoopSource: KoffiFn
  CFMachPortInvalidate: KoffiFn
  CFRunLoopGetMain: KoffiFn
  CFRunLoopAddSource: KoffiFn
  CFRunLoopRemoveSource: KoffiFn
  CFRelease: KoffiFn
  commonModes: unknown
}

let cached: MacApi | null = null

function loadMacApi(): MacApi {
  if (cached) return cached
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi') as typeof Koffi
  const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
  const appServices = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')

  koffi.struct('DriftCGPoint', { x: 'double', y: 'double' })
  koffi.struct('DriftCGSize', { width: 'double', height: 'double' })
  koffi.struct('DriftCGRect', {
    origin: 'DriftCGPoint',
    size: 'DriftCGSize',
  })
  const TAP_CALLBACK = koffi.proto('void *DriftTapCallback(void *proxy, uint32_t type, void *event, void *userInfo)')

  const commonModesSymbol = cf.symbol('kCFRunLoopCommonModes')
  const commonModes = koffi.decode(commonModesSymbol, 'void *')

  const fn = (lib: ReturnType<typeof koffi.load>, prototype: string): KoffiFn =>
    lib.func(prototype) as unknown as KoffiFn

  cached = {
    koffi,
    tapCallbackType: koffi.pointer(TAP_CALLBACK) as unknown,
    AXIsProcessTrusted: fn(appServices, 'bool AXIsProcessTrusted()'),
    CGEventCreate: fn(cg, 'void *CGEventCreate(void *source)'),
    CGEventCreateMouseEvent: fn(
      cg,
      'void *CGEventCreateMouseEvent(void *source, uint32_t mouseType, DriftCGPoint mouseCursorPosition, uint32_t mouseButton)',
    ),
    CGEventCreateKeyboardEvent: fn(cg, 'void *CGEventCreateKeyboardEvent(void *source, uint16_t virtualKey, bool keyDown)'),
    CGEventCreateScrollWheelEvent: fn(
      cg,
      'void *CGEventCreateScrollWheelEvent(void *source, uint32_t units, uint32_t wheelCount, int32_t wheel1, int32_t wheel2)',
    ),
    CGEventPost: fn(cg, 'void CGEventPost(uint32_t tap, void *event)'),
    CGEventSetFlags: fn(cg, 'void CGEventSetFlags(void *event, uint64_t flags)'),
    CGEventGetFlags: fn(cg, 'uint64_t CGEventGetFlags(void *event)'),
    CGEventSetIntegerValueField: fn(cg, 'void CGEventSetIntegerValueField(void *event, uint32_t field, int64_t value)'),
    CGEventGetIntegerValueField: fn(cg, 'int64_t CGEventGetIntegerValueField(void *event, uint32_t field)'),
    CGEventGetLocation: fn(cg, 'DriftCGPoint CGEventGetLocation(void *event)'),
    CGEventSourceCreate: fn(cg, 'void *CGEventSourceCreate(uint32_t stateID)'),
    CGEventTapCreate: fn(
      cg,
      'void *CGEventTapCreate(uint32_t tap, uint32_t place, uint32_t options, uint64_t eventsOfInterest, DriftTapCallback *callback, void *userInfo)',
    ),
    CGEventTapEnable: fn(cg, 'void CGEventTapEnable(void *tap, bool enable)'),
    CGWarpMouseCursorPosition: fn(cg, 'int CGWarpMouseCursorPosition(DriftCGPoint newCursorPosition)'),
    CGDisplayHideCursor: fn(cg, 'int CGDisplayHideCursor(uint32_t display)'),
    CGDisplayShowCursor: fn(cg, 'int CGDisplayShowCursor(uint32_t display)'),
    CGMainDisplayID: fn(cg, 'uint32_t CGMainDisplayID()'),
    CGDisplayBounds: fn(cg, 'DriftCGRect CGDisplayBounds(uint32_t display)'),
    CFMachPortCreateRunLoopSource: fn(cf, 'void *CFMachPortCreateRunLoopSource(void *alloc, void *port, intptr_t order)'),
    CFMachPortInvalidate: fn(cf, 'void CFMachPortInvalidate(void *port)'),
    CFRunLoopGetMain: fn(cf, 'void *CFRunLoopGetMain()'),
    CFRunLoopAddSource: fn(cf, 'void CFRunLoopAddSource(void *runLoop, void *source, void *mode)'),
    CFRunLoopRemoveSource: fn(cf, 'void CFRunLoopRemoveSource(void *runLoop, void *source, void *mode)'),
    CFRelease: fn(cf, 'void CFRelease(void *obj)'),
    commonModes,
  }
  return cached
}

/* ----------------------------- Remote injection ---------------------------- */

function macButtonNumber(button: MouseButton): number {
  return button === 'left' ? 0 : button === 'right' ? 1 : 2
}

function macButtonEventType(button: MouseButton, action: 'down' | 'up'): number {
  if (button === 'left') return action === 'down' ? EVT_LEFT_DOWN : EVT_LEFT_UP
  if (button === 'right') return action === 'down' ? EVT_RIGHT_DOWN : EVT_RIGHT_UP
  return action === 'down' ? EVT_OTHER_DOWN : EVT_OTHER_UP
}

const MULTI_CLICK_MS = 500
const MULTI_CLICK_DISTANCE = 6

class MacInjector implements Injectable {
  readonly supported = true
  private api: MacApi | null = null
  private loadError: string | null = null
  private source: unknown = null
  private position: CGPoint | null = null
  private readonly heldButtons = new Set<MouseButton>()
  private readonly modifiers = new Set<string>()
  private capsLock = false
  private lastClick: { button: MouseButton; at: number; x: number; y: number; count: number } | null = null

  constructor() {
    try {
      this.api = loadMacApi()
    } catch (error) {
      this.loadError = error instanceof Error ? error.message : String(error)
    }
  }

  unavailableReason(): string | null {
    const api = this.api
    if (!api) return `macOS input is unavailable: ${this.loadError ?? 'CoreGraphics did not load'}`
    try {
      if (!api.AXIsProcessTrusted()) {
        return 'Accessibility permission is needed. Allow Drift in System Settings → Privacy & Security → Accessibility.'
      }
    } catch {
      return 'Accessibility permission could not be checked.'
    }
    return null
  }

  private requireApi(): MacApi {
    if (!this.api) throw new Error(this.loadError ?? 'macOS input is unavailable')
    return this.api
  }

  private getSource(api: MacApi): unknown {
    if (!this.source) this.source = api.CGEventSourceCreate(1) // kCGEventSourceStateHIDSystemState
    return this.source
  }

  getBounds(): DisplayBounds {
    const api = this.requireApi()
    const rect = api.CGDisplayBounds(api.CGMainDisplayID()) as CGRect
    const width = Math.round(Number(rect?.size?.width ?? 0))
    const height = Math.round(Number(rect?.size?.height ?? 0))
    return { x: Math.round(Number(rect?.origin?.x ?? 0)), y: Math.round(Number(rect?.origin?.y ?? 0)), width, height }
  }

  private flags(): number {
    return macFlagsFor(this.modifiers, this.capsLock)
  }

  private post(api: MacApi, event: unknown): void {
    if (!event) return
    api.CGEventPost(KCG_HID_EVENT_TAP, event)
    api.CFRelease(event)
  }

  moveTo(x: number, y: number): void {
    const api = this.requireApi()
    const prev = this.position
    const dx = prev ? Math.round(x - prev.x) : 0
    const dy = prev ? Math.round(y - prev.y) : 0
    this.position = { x, y }
    let type = EVT_MOUSE_MOVED
    if (this.heldButtons.has('left')) type = EVT_LEFT_DRAGGED
    else if (this.heldButtons.has('right')) type = EVT_RIGHT_DRAGGED
    else if (this.heldButtons.has('middle')) type = EVT_OTHER_DRAGGED
    const event = api.CGEventCreateMouseEvent(this.getSource(api), type, { x, y }, 0)
    if (!event) return
    // Apps use these fields for drags and window moves, not just the location.
    api.CGEventSetIntegerValueField(event, FIELD_DELTA_X, dx)
    api.CGEventSetIntegerValueField(event, FIELD_DELTA_Y, dy)
    api.CGEventSetFlags(event, this.flags())
    this.post(api, event)
  }

  button(button: MouseButton, action: 'down' | 'up', x: number, y: number): void {
    const api = this.requireApi()
    const now = Date.now()
    let clickCount = 1
    if (action === 'down') {
      this.heldButtons.add(button)
      const last = this.lastClick
      const again =
        last !== null &&
        last.button === button &&
        now - last.at <= MULTI_CLICK_MS &&
        Math.abs(x - last.x) <= MULTI_CLICK_DISTANCE &&
        Math.abs(y - last.y) <= MULTI_CLICK_DISTANCE
      clickCount = again ? last.count + 1 : 1
      this.lastClick = { button, at: now, x, y, count: clickCount }
    } else {
      this.heldButtons.delete(button)
      clickCount = this.lastClick?.button === button ? this.lastClick.count : 1
    }
    const type = macButtonEventType(button, action)
    const event = api.CGEventCreateMouseEvent(this.getSource(api), type, { x, y }, macButtonNumber(button))
    if (!event) return
    // Without click state, two quick clicks never register as a double-click.
    api.CGEventSetIntegerValueField(event, FIELD_CLICK_STATE, clickCount)
    if (button === 'middle') api.CGEventSetIntegerValueField(event, FIELD_MOUSE_BUTTON_NUMBER, 2)
    api.CGEventSetFlags(event, this.flags())
    this.post(api, event)
    this.position = { x, y }
  }

  wheel(deltaX: number, deltaY: number): void {
    const api = this.requireApi()
    // Controller convention: +deltaY scrolls up/away, +deltaX scrolls right.
    // Quartz uses the opposite horizontal sign and the same vertical sign.
    const wheel1 = Math.round(deltaY)
    const wheel2 = -Math.round(deltaX)
    const event = api.CGEventCreateScrollWheelEvent(this.getSource(api), 1, 2, wheel1, wheel2)
    if (!event) return
    api.CGEventSetFlags(event, this.flags())
    this.post(api, event)
  }

  key(code: string, action: 'down' | 'up'): void {
    const api = this.requireApi()
    const keycode = CODE_TO_MAC_KEYCODE[code]
    if (keycode === undefined) return
    const isModifier =
      code === 'ShiftLeft' ||
      code === 'ShiftRight' ||
      code === 'ControlLeft' ||
      code === 'ControlRight' ||
      code === 'AltLeft' ||
      code === 'AltRight' ||
      code === 'MetaLeft' ||
      code === 'MetaRight' ||
      code === 'Fn'

    if (code === 'CapsLock') {
      if (action === 'down') this.capsLock = !this.capsLock
    } else if (isModifier) {
      if (action === 'down') this.modifiers.add(code)
      else this.modifiers.delete(code)
    }
    const event = api.CGEventCreateKeyboardEvent(this.getSource(api), keycode, action === 'down')
    if (!event) return
    api.CGEventSetFlags(event, this.flags())
    this.post(api, event)
  }

  releaseAll(heldKeys: Iterable<string>, heldButtons: Iterable<MouseButton>): void {
    const keys = [...heldKeys]
    for (const code of keys) this.key(code, 'up')
    const buttons = [...heldButtons]
    for (const button of buttons) {
      // Release at the last known position; moving is unnecessary for a clean exit.
      this.button(button, 'up', this.position?.x ?? 0, this.position?.y ?? 0)
    }
    // Also release any modifier that may have been left behind by a missed key-up.
    for (const code of [...this.modifiers]) this.key(code, 'up')
    this.modifiers.clear()
    this.heldButtons.clear()
    this.lastClick = null
    this.position = null
    this.capsLock = false
  }

  dispose(): void {
    const api = this.api
    if (api && this.source) {
      try {
        api.CFRelease(this.source)
      } catch {
        // ignore
      }
    }
    this.source = null
  }
}

/* ----------------------------- Local input hooks --------------------------- */

type TapCallback = (proxy: bigint | null, type: number, event: bigint | null, userInfo: bigint | null) => bigint | null

export class MacCapture implements Capturable {
  readonly supported = true
  private api: MacApi | null = null
  private tap: bigint | null = null
  private source: bigint | null = null
  private callbackPtr: bigint | null = null
  private runLoop: bigint | null = null
  private armedEdge: Edge | null = null
  private captured = false
  private cursorHidden = false
  private readonly tracker = new ShortcutTracker()
  private readonly heldKeycodes = new Set<number>()
  private bounds = { x: 0, y: 0, width: 1440, height: 900 }
  private center = { x: 720, y: 450 }

  constructor(private readonly callbacks: CaptureCallbacks) {}

  isRunning(): boolean {
    return this.tap !== null
  }

  start(): string | null {
    if (this.isRunning()) return null
    try {
      const api = loadMacApi()
      this.api = api
      if (!api.AXIsProcessTrusted()) {
        return 'Accessibility permission is needed before Drift can capture your keyboard and mouse.'
      }
      this.refreshMetrics()

      const mask = CAPTURE_EVENT_TYPES.reduce((acc, type) => acc | (1n << BigInt(type)), 0n)
      const callback: TapCallback = (proxy, type, event, userInfo) => {
        try {
          return this.onEvent(proxy, type, event, userInfo)
        } catch (error) {
          console.error('[drift] event tap error', error)
          return event
        }
      }
      const callbackPtr = api.koffi.register(callback as never, api.tapCallbackType as never)
      const tap = api.CGEventTapCreate(
        KCG_HID_EVENT_TAP,
        KCG_HEAD_INSERT_EVENT_TAP,
        KCG_EVENT_TAP_OPTION_DEFAULT,
        mask,
        callbackPtr,
        null,
      ) as bigint | null
      if (!tap) {
        api.koffi.unregister(callbackPtr)
        return 'macOS refused the input tap. Allow Drift in System Settings → Privacy & Security → Accessibility, then try again.'
      }
      const source = api.CFMachPortCreateRunLoopSource(null, tap, 0) as bigint | null
      if (!source) {
        api.CFMachPortInvalidate(tap)
        api.CFRelease(tap)
        api.koffi.unregister(callbackPtr)
        return 'Could not attach the macOS input tap.'
      }
      const runLoop = api.CFRunLoopGetMain() as bigint
      api.CFRunLoopAddSource(runLoop, source, api.commonModes)
      api.CGEventTapEnable(tap, true)

      this.tap = tap
      this.source = source
      this.callbackPtr = callbackPtr
      this.runLoop = runLoop
      return null
    } catch (error) {
      this.stop()
      return error instanceof Error ? error.message : String(error)
    }
  }

  stop(): void {
    const api = this.api
    if (!api) return
    const { tap, source, runLoop, callbackPtr } = this
    this.tap = null
    this.source = null
    this.runLoop = null
    this.callbackPtr = null
    try {
      if (tap) {
        api.CGEventTapEnable(tap, false)
        if (source && runLoop) api.CFRunLoopRemoveSource(runLoop, source, api.commonModes)
        api.CFMachPortInvalidate(tap)
      }
    } catch {
      // best-effort cleanup
    }
    try {
      if (source) api.CFRelease(source)
      if (tap) api.CFRelease(tap)
      if (callbackPtr !== null) api.koffi.unregister(callbackPtr)
    } catch {
      // ignore
    }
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
    // Keep heldKeycodes: a modifier held while capture starts must still be
    // reported as a release, not as a fresh press.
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

  setCursorHidden(hidden: boolean): void {
    const api = this.api
    if (!api) return
    if (hidden === this.cursorHidden) return
    this.cursorHidden = hidden
    try {
      const display = api.CGMainDisplayID()
      if (hidden) api.CGDisplayHideCursor(display)
      else api.CGDisplayShowCursor(display)
    } catch {
      // cosmetic
    }
  }

  private refreshMetrics(): void {
    const api = this.api ?? (this.api = loadMacApi())
    try {
      const rect = api.CGDisplayBounds(api.CGMainDisplayID()) as CGRect
      const width = Math.round(Number(rect?.size?.width ?? 0))
      const height = Math.round(Number(rect?.size?.height ?? 0))
      if (width >= 2 && height >= 2) {
        this.bounds = {
          x: Math.round(Number(rect?.origin?.x ?? 0)),
          y: Math.round(Number(rect?.origin?.y ?? 0)),
          width,
          height,
        }
        this.center = { x: Math.round(this.bounds.x + width / 2), y: Math.round(this.bounds.y + height / 2) }
      }
    } catch {
      // keep previous metrics
    }
  }

  private warpToCenter(): void {
    const api = this.api
    if (!api) return
    try {
      api.CGWarpMouseCursorPosition(this.center)
    } catch {
      // ignore
    }
  }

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
      api.CGWarpMouseCursorPosition(point)
    } catch {
      // ignore
    }
  }

  private onEvent(proxy: bigint | null, type: number, event: bigint | null, userInfo: bigint | null): bigint | null {
    void proxy
    void userInfo
    const api = this.api
    if (!api || event === null) return event

    if (
      type === EVT_TAP_DISABLED_BY_TIMEOUT ||
      type === EVT_TAP_DISABLED_BY_USER_INPUT ||
      type === -2 ||
      type === -1
    ) {
      if (this.tap) {
        try {
          api.CGEventTapEnable(this.tap, true)
        } catch {
          // ignore
        }
      }
      return event
    }

    if (type === EVT_KEY_DOWN || type === EVT_KEY_UP || type === EVT_FLAGS_CHANGED) {
      return this.onKey(api, type, event)
    }

    const isMotion =
      type === EVT_MOUSE_MOVED || type === EVT_LEFT_DRAGGED || type === EVT_RIGHT_DRAGGED || type === EVT_OTHER_DRAGGED

    if (this.captured) {
      if (isMotion) {
        const dx = Number(api.CGEventGetIntegerValueField(event, FIELD_DELTA_X))
        const dy = Number(api.CGEventGetIntegerValueField(event, FIELD_DELTA_Y))
        if (dx !== 0 || dy !== 0) this.callbacks.onInput({ type: 'move', dx, dy })
        this.warpToCenter()
        return null
      }
      if (type === EVT_LEFT_DOWN || type === EVT_LEFT_UP || type === EVT_RIGHT_DOWN || type === EVT_RIGHT_UP || type === EVT_OTHER_DOWN || type === EVT_OTHER_UP) {
        let button: MouseButton = 'left'
        if (type === EVT_RIGHT_DOWN || type === EVT_RIGHT_UP) button = 'right'
        else if (type === EVT_OTHER_DOWN || type === EVT_OTHER_UP) button = 'middle'
        const action: 'down' | 'up' =
          type === EVT_LEFT_DOWN || type === EVT_RIGHT_DOWN || type === EVT_OTHER_DOWN ? 'down' : 'up'
        this.callbacks.onInput({ type: 'button', button, action })
        return null
      }
      if (type === EVT_SCROLL_WHEEL) {
        // Quartz uses the opposite horizontal sign from the controller convention
        // (+deltaX scrolls right), which is also what Windows' HWHEEL expects.
        const deltaY = Number(api.CGEventGetIntegerValueField(event, FIELD_SCROLL_DELTA_AXIS_1))
        const deltaX = -Number(api.CGEventGetIntegerValueField(event, FIELD_SCROLL_DELTA_AXIS_2))
        if (deltaY !== 0 || deltaX !== 0) this.callbacks.onInput({ type: 'wheel', deltaX, deltaY })
        return null
      }
      return null
    }

    // Armed and idle: watch for the pointer reaching the chosen screen edge.
    if (type === EVT_MOUSE_MOVED && this.armedEdge) {
      const location = api.CGEventGetLocation(event) as CGPoint
      const edge = this.armedEdge
      const { x, y, width, height } = this.bounds
      const xNorm = (Number(location.x) - x) / Math.max(1, width - 1)
      const yNorm = (Number(location.y) - y) / Math.max(1, height - 1)
      const atEdge =
        (edge === 'left' && location.x <= x) ||
        (edge === 'right' && location.x >= x + width - 1) ||
        (edge === 'top' && location.y <= y) ||
        (edge === 'bottom' && location.y >= y + height - 1)
      if (atEdge) {
        this.callbacks.onEnter(edge, clamp01(xNorm), clamp01(yNorm))
        if (this.captured) {
          this.warpToCenter()
          return null
        }
      }
    }
    return event
  }

  private onKey(api: MacApi, type: number, event: bigint): bigint | null {
    const keycode = Number(api.CGEventGetIntegerValueField(event, FIELD_KEYBOARD_KEYCODE))
    const code = MAC_KEYCODE_TO_CODE[keycode]
    if (!code) return this.captured ? null : event

    let action: 'down' | 'up'
    if (type === EVT_FLAGS_CHANGED) {
      if (this.heldKeycodes.has(keycode)) {
        this.heldKeycodes.delete(keycode)
        action = 'up'
      } else {
        this.heldKeycodes.add(keycode)
        action = 'down'
      }
    } else {
      action = type === EVT_KEY_DOWN ? 'down' : 'up'
      if (action === 'down') this.heldKeycodes.add(keycode)
      else this.heldKeycodes.delete(keycode)
    }

    const result = this.tracker.handle(code, action, this.captured)
    if (result.hotkey) this.callbacks.onHotkey(result.hotkey)
    if (result.suppress) {
      if (this.captured && !result.hotkey) {
        const ev: RemoteInputEvent = { type: 'key', code, action }
        this.callbacks.onInput(ev)
      }
      return null
    }
    return event
  }
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

export function createMacInjector(): Injectable {
  return new MacInjector()
}

export function createMacCapture(callbacks: CaptureCallbacks): Capturable {
  return new MacCapture(callbacks)
}
