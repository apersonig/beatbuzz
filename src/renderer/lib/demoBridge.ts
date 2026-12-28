import type { DriftBridge } from '@shared/api'
import { createPairingCode } from '@shared/protocol'
import {
  PIP_DEFAULT_WIDTH,
  PIP_MAX_WIDTH,
  PIP_MIN_WIDTH,
  type AppState,
  type ConnectRequest,
  type DeviceInfo,
  type DiscoveredHost,
  type Edge,
  type OSPlatform,
  type PairedHost,
  type PermissionKind,
  type Role,
} from '@shared/types'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function clampWidth(width: number): number {
  if (!Number.isFinite(width)) return PIP_DEFAULT_WIDTH
  return Math.round(Math.max(PIP_MIN_WIDTH, Math.min(PIP_MAX_WIDTH, width)))
}

export interface DemoBridge extends DriftBridge {
  setDemoPlatform(platform: 'win32' | 'darwin'): void
}

export function createDemoBridge(): DemoBridge {
  let platform: OSPlatform = 'win32'
  let listeners = new Set<(state: AppState) => void>()
  let state: AppState
  let scanTimer: number | null = null
  let seq = 0
  let other: DeviceInfo
  let scanSchedule = 0

  const emit = (): void => {
    const snapshot = structuredClone(state)
    for (const listener of [...listeners]) listener(snapshot)
  }

  const idleLink = (): AppState['controller']['link'] => ({
    status: 'idle',
    host: null,
    address: null,
    port: null,
    error: null,
    errorCode: null,
    mediaLive: false,
    video: null,
    paired: false,
  })

  const otherHost = (): DiscoveredHost => ({
    id: other.id,
    name: other.name,
    platform: other.platform,
    address: platform === 'darwin' ? '192.168.1.24' : '192.168.1.42',
    port: 47821,
    paired: state.settings.pairedHosts.some((item) => item.hostId === other.id),
    lastSeen: Date.now(),
  })

  const scheduleScan = (delayMs: number): void => {
    if (scanTimer !== null) window.clearTimeout(scanTimer)
    scanSchedule += 1
    const ticket = scanSchedule
    scanTimer = window.setTimeout(() => {
      if (ticket !== scanSchedule) return
      if (state.settings.role !== 'controller') return
      const host = otherHost()
      // Refresh lastSeen without duplicating.
      const existing = state.controller.discovered.findIndex((item) => item.id === host.id)
      if (existing >= 0) state.controller.discovered[existing] = host
      else state.controller.discovered.push(host)
      emit()
    }, delayMs)
  }

  const reset = (nextPlatform: OSPlatform): void => {
    platform = nextPlatform
    seq += 1
    scanSchedule += 1
    if (scanTimer !== null) window.clearTimeout(scanTimer)
    scanTimer = null
    const isMac = platform === 'darwin'
    const device: DeviceInfo = isMac
      ? { id: 'demo-mac', name: 'Studio Mac', platform: 'darwin' }
      : { id: 'demo-pc', name: 'Studio PC', platform: 'win32' }
    other = isMac
      ? { id: 'demo-pc-remote', name: 'Studio PC', platform: 'win32' }
      : { id: 'demo-mac-remote', name: 'Studio Mac', platform: 'darwin' }
    const address = isMac ? '192.168.1.42' : '192.168.1.24'
    state = {
      platform,
      version: '1.0.0',
      device,
      settings: {
        deviceId: device.id,
        deviceName: device.name,
        role: isMac ? 'host' : 'controller',
        edge: 'right',
        pipWidth: PIP_DEFAULT_WIDTH,
        pipPinned: false,
        tcpPort: 47821,
        discoveryPort: 47820,
        pairedHosts: [],
      },
      permissions: { screen: 'granted', accessibility: true, inputHooks: true },
      host: {
        enabled: true,
        running: true,
        error: null,
        code: isMac ? '482913' : '731046',
        addresses: [address],
        port: 47821,
        controllers: isMac
          ? [{ id: 'demo-pc-remote', name: 'Studio PC', platform: 'win32', pairedAt: Date.now() - 1000 * 60 * 60 * 26 }]
          : [],
        activeController: null,
        capture: { status: 'idle', error: null },
      },
      controller: {
        scanning: true,
        discovered: [],
        link: idleLink(),
        controlling: false,
        pinned: false,
        pipVisible: false,
        captureError: null,
        controlError: null,
      },
      network: { addresses: [address] },
    }
    if (!isMac) scheduleScan(700)
  }

  reset('win32')

  const teardown = (): void => {
    seq += 1
    state.controller.link = idleLink()
    state.controller.controlling = false
    state.controller.pipVisible = false
    state.controller.controlError = null
    state.controller.pinned = false
    state.settings.pipPinned = false
  }

  const bridge: DemoBridge = {
    isElectron: false,
    isDemo: true,
    get platform() {
      return platform
    },
    async getBootstrap() {
      return structuredClone(state)
    },
    async setRole(role: Role) {
      if (state.settings.role === role) return
      teardown()
      state.settings.role = role
      if (role === 'controller') {
        state.controller.discovered = []
        scanSchedule += 1
        if (scanTimer !== null) window.clearTimeout(scanTimer)
        scanTimer = window.setTimeout(() => {
          if (state.settings.role !== 'controller') return
          state.controller.discovered = [otherHost()]
          emit()
        }, 520)
      } else {
        scanSchedule += 1
        if (scanTimer !== null) window.clearTimeout(scanTimer)
        state.host.capture = { status: 'idle', error: null }
      }
      emit()
    },
    async setEdge(edge: Edge) {
      state.settings.edge = edge
      emit()
    },
    async setPipWidth(width: number, _commit = true) {
      const clamped = clampWidth(width)
      state.settings.pipWidth = clamped
      emit()
      return clamped
    },
    async setPipPinned(pinned: boolean) {
      state.settings.pipPinned = pinned
      state.controller.pinned = pinned
      const live = state.controller.link.status === 'live'
      if (pinned && live) state.controller.pipVisible = true
      else if (!pinned && !state.controller.controlling) state.controller.pipVisible = false
      emit()
    },
    async setDeviceName(name: string) {
      const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40)
      if (!clean) throw new Error('Enter a name for this computer.')
      state.device.name = clean
      state.settings.deviceName = clean
      emit()
    },
    async setHostEnabled(enabled: boolean) {
      state.host.enabled = enabled
      state.host.running = enabled
      if (!enabled) {
        state.host.activeController = null
        state.host.capture = { status: 'idle', error: null }
      }
      emit()
    },
    async regenerateCode() {
      let next = createPairingCode()
      while (next === state.host.code) next = createPairingCode()
      state.host.code = next
      emit()
    },
    async revokeController(id: string) {
      state.host.controllers = state.host.controllers.filter((item) => item.id !== id)
      if (state.host.activeController?.id === id) state.host.activeController = null
      emit()
    },
    async disconnectController() {
      teardown()
      emit()
    },
    async rescan() {
      if (state.settings.role !== 'controller') return
      state.controller.discovered = []
      emit()
      scheduleScan(850)
    },
    async connect(request: ConnectRequest) {
      const address = String(request.address ?? '').trim()
      if (!address) throw new Error('Enter the Wi-Fi address shown on the other computer.')
      const port = Number(request.port)
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a valid port number.')
      const saved = request.hostId ? state.settings.pairedHosts.find((item) => item.hostId === request.hostId) : undefined
      const code = String(request.code ?? '').trim()
      const useCode = Boolean(code) || !saved
      if (useCode && !/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code shown on the other computer.')
      teardown()
      const goto = ++seq
      const host: DeviceInfo = {
        id: request.hostId || other.id,
        name: String(request.name || other.name).slice(0, 80),
        platform: request.platform || other.platform,
      }
      state.controller.link = {
        status: useCode ? 'pairing' : 'connecting',
        host,
        address,
        port,
        error: null,
        errorCode: null,
        mediaLive: false,
        video: null,
        paired: !useCode,
      }
      emit()
      await delay(useCode ? 760 : 480)
      if (goto !== seq) return
      const pairedRecord: PairedHost = {
        hostId: host.id,
        name: host.name,
        address,
        port,
        token: 'demo-token-not-a-secret',
      }
      state.settings.pairedHosts = state.settings.pairedHosts.filter((item) => item.hostId !== host.id)
      state.settings.pairedHosts.push({
        hostId: pairedRecord.hostId,
        name: pairedRecord.name,
        address: pairedRecord.address,
        port: pairedRecord.port,
      })
      const found = state.controller.discovered.find((item) => item.id === host.id)
      if (found) {
        found.paired = true
        found.lastSeen = Date.now()
      } else {
        state.controller.discovered.push({
          id: host.id,
          name: host.name,
          platform: host.platform,
          address,
          port,
          paired: true,
          lastSeen: Date.now(),
        })
      }
      state.controller.link = {
        status: 'live',
        host,
        address,
        port,
        error: null,
        errorCode: null,
        mediaLive: true,
        video: { width: 3024, height: 1964 },
        paired: true,
      }
      state.controller.controlError = null
      state.controller.pipVisible = state.settings.pipPinned
      emit()
    },
    async cancelConnect() {
      teardown()
      emit()
    },
    async disconnectHost() {
      state.host.activeController = null
      emit()
    },
    async takeControl() {
      if (state.settings.role !== 'controller') return
      if (state.controller.link.status !== 'live' || !state.controller.link.mediaLive) {
        state.controller.controlError = 'The screen link is not ready yet. Give it a moment and try again.'
        emit()
        return
      }
      state.controller.controlling = true
      state.controller.controlError = null
      state.controller.pipVisible = true
      emit()
    },
    async returnToPc() {
      state.controller.controlling = false
      state.controller.pipVisible = Boolean(state.settings.pipPinned && state.controller.link.status === 'live')
      emit()
    },
    async requestPermission(kind: PermissionKind) {
      // The demo treats a request as an immediate grant. The desktop app waits
      // for macOS, which applies the change after Drift restarts.
      if (kind === 'screen') state.permissions.screen = 'granted'
      if (kind === 'accessibility') {
        state.permissions.accessibility = true
        // Like the desktop app, a granted Accessibility permission lets input capture start.
        state.controller.captureError = null
      }
      emit()
    },
    async restartApp() {
      // The desktop app quits and starts again; the browser demo stays open.
    },
    async retryCapture() {
      state.controller.captureError = null
      emit()
    },
    async copyText(text: string) {
      try {
        await navigator.clipboard.writeText(text)
      } catch {
        // clipboard may be blocked in an iframe preview
      }
    },
    onState(callback: (next: AppState) => void) {
      listeners.add(callback)
      return () => {
        listeners.delete(callback)
      }
    },
    setDemoPlatform(next: 'win32' | 'darwin') {
      reset(next)
      emit()
    },
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (event) => {
      if (state.settings.role !== 'controller' || state.controller.link.status !== 'live') return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select')) return
      if (!(event.ctrlKey || event.metaKey) || !event.altKey) return
      if (event.code === 'Space') {
        event.preventDefault()
        // Matches the desktop app: the shortcut only releases active control.
        if (state.controller.controlling) void bridge.returnToPc()
      } else if (state.controller.controlling && (event.code === 'Equal' || event.code === 'NumpadAdd')) {
        event.preventDefault()
        const step = Math.max(32, Math.round(state.settings.pipWidth * 0.08))
        void bridge.setPipWidth(state.settings.pipWidth + step, true)
      } else if (state.controller.controlling && (event.code === 'Minus' || event.code === 'NumpadSubtract')) {
        event.preventDefault()
        const step = Math.max(32, Math.round(state.settings.pipWidth * 0.08))
        void bridge.setPipWidth(state.settings.pipWidth - step, true)
      }
    })
  }

  return bridge
}
