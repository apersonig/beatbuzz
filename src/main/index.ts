import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  ipcMain,
  screen,
  session,
  shell,
  systemPreferences,
  type Rectangle,
  type Session,
  type Streams,
} from 'electron'
import { join } from 'node:path'
import {
  PIP_DEFAULT_WIDTH,
  PIP_MARGIN,
  PIP_MAX_WIDTH,
  PIP_MIN_WIDTH,
  type AppState,
  type ConnectRequest,
  type ControllerLink,
  type DeviceInfo,
  type DiscoveredHost,
  type Edge,
  type LinkStatus,
  type PairedHost,
  type PermissionKind,
  type Permissions,
  type PipHostConfig,
  type PipStateUpdate,
  type RemoteInputEvent,
  type Role,
  type SignalPayload,
} from '../shared/types'
import {
  createPairingCode,
  normalizeEdge,
  normalizePlatform,
  parseInputEvent,
} from '../shared/protocol'
import type { ControlStartEvent, PipLinkEvent, PipPairedEvent } from '../shared/api'
import { DiscoveryService } from './discovery'
import { HostServer } from './host-server'
import { createPlatformCapture, createPlatformInjector } from './input'
import type { Capturable, Injectable } from './input/native-types'
import { TargetController } from './input/target-controller'
import { localAddresses } from './network'
import { pickScreenSource } from './screen-source'
import { SettingsStore, currentPlatform } from './settings'

app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

const DEV_URL = process.env.VITE_DEV_SERVER_URL ?? null
const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'

let store: SettingsStore
let mainWindow: BrowserWindow | null = null
let pipWindow: BrowserWindow | null = null
let pipRendererReady = false
let discovery: DiscoveryService
let hostServer: HostServer
let capture: Capturable | null = null
let injector: Injectable | null = null
let targetController: TargetController | null = null
let permissionTimer: NodeJS.Timeout | null = null

let discovered: DiscoveredHost[] = []
let hostError: string | null = null
let hostGeneration = 0
let captureStatus: AppState['host']['capture'] = { status: 'idle', error: null }
let lastCaptureError: string | null = null
let pendingConnect: (PendingConnect & { sent: boolean }) | null = null
let pipAspect = 16 / 10
let pipVisible = false
let controlling = false
let captureError: string | null = null
let controlError: string | null = null
let lastEnterAt = 0
let lastPermissionsKey = ''
let cleanupDone = false

interface PendingConnect {
  config: PipHostConfig
  host: DeviceInfo
  address: string
  port: number
  pairing: boolean
}

const idleLink = (): ControllerLink => ({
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

let link: ControllerLink = idleLink()

function idlePipState(): PipStateUpdate {
  return {
    active: controlling,
    pinned: store?.get().pipPinned ?? false,
    linkStatus: link.status,
    hostName: link.host?.name ?? null,
    error: link.error,
  }
}

function deviceInfo(): DeviceInfo {
  const s = store.get()
  return { id: s.deviceId, name: s.deviceName, platform: currentPlatform() }
}

function safePipWidth(width: number, workArea: Rectangle): number {
  const maxByWidth = Math.max(200, workArea.width - PIP_MARGIN * 2)
  const maxByHeight = Math.max(240, Math.floor(workArea.height * 0.82 * pipAspect))
  const maxWidth = Math.max(240, Math.min(PIP_MAX_WIDTH, maxByWidth, maxByHeight))
  const minWidth = Math.min(PIP_MIN_WIDTH, maxWidth)
  const numeric = Number.isFinite(width) ? width : PIP_DEFAULT_WIDTH
  return Math.round(Math.max(minWidth, Math.min(maxWidth, numeric)))
}

function primaryWorkArea(): Rectangle {
  return screen.getPrimaryDisplay().workArea
}

function pipBoundsFor(width: number, workArea = primaryWorkArea()): { bounds: Rectangle; width: number } {
  const clamped = safePipWidth(width, workArea)
  const height = Math.max(160, Math.round(clamped / pipAspect))
  const x = Math.round(workArea.x + workArea.width - clamped - PIP_MARGIN)
  const y = Math.round(workArea.y + workArea.height - height - PIP_MARGIN)
  return { bounds: { x, y, width: clamped, height }, width: clamped }
}

function applyPipBounds(): void {
  const win = pipWindow
  if (!win || win.isDestroyed()) return
  const { bounds, width } = pipBoundsFor(store.get().pipWidth)
  if (width !== store.get().pipWidth) store.setRuntime({ pipWidth: width })
  win.setBounds(bounds, false)
}

/* ------------------------------- Permissions ------------------------------- */

function screenPermission(): Permissions['screen'] {
  try {
    return systemPreferences.getMediaAccessStatus('screen') as Permissions['screen']
  } catch {
    return 'unknown'
  }
}

function buildPermissions(): Permissions {
  const inputHooks = IS_WIN || IS_MAC
  if (!IS_MAC) {
    return { screen: 'granted', accessibility: true, inputHooks }
  }
  let accessibility = false
  try {
    accessibility = systemPreferences.isTrustedAccessibilityClient(false)
  } catch {
    accessibility = false
  }
  return { screen: screenPermission(), accessibility, inputHooks }
}

/* -------------------------------- App state -------------------------------- */

function publicState(): AppState {
  const s = store.get()
  const pairedHostIds = new Set(s.pairedHosts.map((item) => item.hostId))
  const hosts = discovered.map((host) => ({ ...host, paired: pairedHostIds.has(host.id) }))
  const hostState = hostServer?.activeInfo() ?? null
  return {
    platform: currentPlatform(),
    version: app.getVersion(),
    device: deviceInfo(),
    settings: {
      deviceId: s.deviceId,
      deviceName: s.deviceName,
      role: s.role,
      edge: s.edge,
      pipWidth: s.pipWidth,
      pipPinned: s.pipPinned,
      tcpPort: s.tcpPort,
      discoveryPort: s.discoveryPort,
      pairedHosts: s.pairedHosts.map(({ hostId, name, address, port }) => ({ hostId, name, address, port })),
    },
    permissions: buildPermissions(),
    host: {
      enabled: s.hostEnabled,
      running: hostServer?.isRunning() ?? false,
      error: hostError,
      code: s.pairingCode,
      addresses: localAddresses(),
      port: s.tcpPort,
      controllers: s.pairedControllers.map(({ id, name, platform, pairedAt }) => ({ id, name, platform, pairedAt })),
      activeController: hostState,
      // Keep the last capture error visible after the other computer
      // disconnects, so the person at this computer can fix it.
      capture: { ...captureStatus, error: captureStatus.error ?? lastCaptureError },
    },
    controller: {
      scanning: s.role === 'controller',
      discovered: hosts,
      link: {
        ...link,
        paired: link.host ? pairedHostIds.has(link.host.id) : link.paired,
      },
      controlling,
      pinned: s.pipPinned,
      pipVisible,
      captureError,
      controlError,
    },
    network: { addresses: localAddresses() },
  }
}

function emitState(): void {
  if (!store) return
  const state = publicState()
  for (const win of [mainWindow, pipWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('app:state', state)
  }
}

function sendPipState(): void {
  if (!pipWindow || pipWindow.isDestroyed() || !pipRendererReady) return
  pipWindow.webContents.send('pip:state', idlePipState())
}

/* --------------------------------- Windows --------------------------------- */

function rendererUrl(page: 'index.html' | 'pip.html'): string {
  if (!DEV_URL) return page
  const base = DEV_URL.endsWith('/') ? DEV_URL : `${DEV_URL}/`
  return new URL(page, base).toString()
}

async function loadRenderer(win: BrowserWindow, page: 'index.html' | 'pip.html'): Promise<void> {
  if (DEV_URL) await win.loadURL(rendererUrl(page))
  else await win.loadFile(join(__dirname, '..', 'dist', page))
}

function preloadPath(): string {
  return join(__dirname, 'preload.cjs')
}

async function createMainWindow(): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    width: 1260,
    height: 850,
    minWidth: 1020,
    minHeight: 710,
    show: false,
    title: 'Drift',
    backgroundColor: '#F2EEE6',
    ...(IS_MAC
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 20, y: 20 } }
      : IS_WIN
        ? {
            titleBarStyle: 'hidden' as const,
            titleBarOverlay: { color: '#F2EEE6', symbolColor: '#1B1D18', height: 52 },
          }
        : {}),
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      // Keep screen capture and WebRTC answers running while the window is
      // covered or minimized on the Mac that shares its screen.
      backgroundThrottling: false,
    },
  })
  mainWindow = win
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (DEV_URL && url.startsWith(DEV_URL)) return
    event.preventDefault()
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
    if (!cleanupDone) app.quit()
  })
  win.on('focus', () => refreshPermissions())
  await loadRenderer(win, 'index.html')
  return win
}

async function createPipWindow(): Promise<BrowserWindow> {
  if (pipWindow && !pipWindow.isDestroyed()) return pipWindow
  pipRendererReady = false
  pipAspect = 16 / 10
  const { bounds } = pipBoundsFor(store.get().pipWidth)
  const win = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    roundedCorners: true,
    title: 'Drift preview',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  })
  pipWindow = win
  try {
    win.setAlwaysOnTop(true, 'screen-saver')
  } catch {
    // fallback level not available on this OS
  }
  if (IS_MAC) {
    try {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    } catch {
      // ignore
    }
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.on('closed', () => {
    if (pipWindow !== win) return
    pipWindow = null
    pipRendererReady = false
    pipVisible = false
    if (controlling) exitRemoteControl('preview-closed', false)
    sendPipState()
    emitState()
  })
  await loadRenderer(win, 'pip.html')
  applyPipBounds()
  return win
}

function showPip(): void {
  const win = pipWindow
  if (!win || win.isDestroyed()) return
  applyPipBounds()
  try {
    win.setAlwaysOnTop(true, 'screen-saver')
  } catch {
    // ignore
  }
  win.showInactive()
  pipVisible = true
}

function hidePip(): void {
  const win = pipWindow
  if (win && !win.isDestroyed()) win.hide()
  pipVisible = false
}

/* ------------------------------ Host (the Mac) ------------------------------ */

async function startHosting(): Promise<void> {
  if (store.get().role !== 'host' || !store.get().hostEnabled) {
    emitState()
    return
  }
  const generation = ++hostGeneration
  hostError = null
  emitState()
  try {
    await hostServer.start(store.get().tcpPort)
    if (generation !== hostGeneration || store.get().role !== 'host' || !store.get().hostEnabled) {
      return
    }
    discovery.startHost(deviceInfo(), store.get().tcpPort, store.get().discoveryPort)
  } catch (error) {
    if (generation !== hostGeneration) return
    const code = (error as NodeJS.ErrnoException)?.code
    hostError =
      code === 'EADDRINUSE'
        ? `Port ${store.get().tcpPort} is already in use. Close the other app using it and try again.`
        : `Could not start sharing: ${error instanceof Error ? error.message : String(error)}`
    console.error('[drift] host start failed', error)
  }
  emitState()
}

async function stopHosting(): Promise<void> {
  hostGeneration += 1
  discovery.stop()
  targetController?.end()
  captureStatus = { status: 'idle', error: null }
  lastCaptureError = null
  try {
    await hostServer.stop()
  } catch {
    // ignore
  }
  hostError = null
  emitState()
}

function setupSessionCapture(): void {
  const ses: Session = session.defaultSession
  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      let replied = false
      // The handler callback can only be called once, and it throws when the
      // renderer cancelled the request while getSources() was still running.
      const reply = (streams: Streams | null): void => {
        if (replied) return
        replied = true
        try {
          callback(streams)
        } catch (error) {
          console.warn('[drift] display media reply failed', error)
        }
      }
      void (async () => {
        try {
          if (IS_MAC) {
            // macOS reads Screen Recording access when the process starts. If
            // it is not effective in this run, getSources() returns no usable
            // screen (and may prompt again), so answer empty and let the
            // renderer explain how to allow Drift and restart it.
            const screenState = screenPermission()
            if (screenState === 'denied' || screenState === 'restricted' || screenState === 'not-determined') {
              console.warn('[drift] display capture skipped: Screen Recording is not active in this run of Drift')
              reply({})
              return
            }
          }
          const primary = screen.getPrimaryDisplay()
          const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
          const source = pickScreenSource(sources, primary)
          if (!source) {
            // Chromium turns an empty reply into "Invalid capture constraints";
            // the renderer translates that into a clear message for the user.
            console.warn('[drift] no screen source available for display capture')
            reply({})
            return
          }
          reply({ video: source })
        } catch (error) {
          console.error('[drift] display media request failed', error)
          reply({})
        }
      })()
    },
    { useSystemPicker: false },
  )
}

function handleControllerSignal(payload: SignalPayload): void {
  if (store.get().role !== 'host') return
  if (payload.kind === 'offer') {
    captureStatus = { status: 'starting', error: null }
    lastCaptureError = null
    emitState()
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('host:signal', payload)
}

function wireHostServer(): void {
  hostServer = new HostServer({
    store,
    hostInfo: () => deviceInfo(),
    onChange: () => emitState(),
    onActiveClosed: () => {
      targetController?.end()
      if (captureStatus.status !== 'idle') {
        captureStatus = { status: 'idle', error: null }
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('host:stop-capture')
      }
      emitState()
    },
  })
  hostServer.onSignalFromController = (payload) => handleControllerSignal(payload)
}

/* ----------------------------- Controller (the PC) -------------------------- */

function armCapture(): void {
  if (!capture) return
  const live = link.status === 'live' && link.mediaLive
  if (store.get().role === 'controller' && live && capture.isRunning() && !controlling) {
    capture.setArmed(store.get().edge)
  } else {
    capture.setArmed(null)
  }
}

function startControllerCapture(): void {
  if (!capture) {
    capture = createPlatformCapture({
      onEnter: (edge, xNorm, yNorm) => handleCaptureEnter(edge, xNorm, yNorm),
      onInput: (event) => forwardRemoteInput(event),
      onHotkey: (action) => handleCaptureHotkey(action),
    })
  }
  if (!capture.isRunning()) {
    const error = capture.start()
    captureError = error
    if (error) console.warn('[drift] input capture unavailable:', error)
  } else {
    captureError = null
  }
  armCapture()
}

function enterControllerMode(): void {
  if (!discovery) return
  discovered = []
  link = idleLink()
  discovery.startController(store.get().deviceId, store.get().discoveryPort, (hosts) => {
    discovered = hosts
    emitState()
  })
  startControllerCapture()
  emitState()
}

function teardownControllerConnection(emit = true): void {
  if (controlling) {
    controlling = false
    capture?.setCaptured(false)
    if (pipWindow && !pipWindow.isDestroyed()) pipWindow.webContents.send('pip:control-end')
  }
  capture?.setArmed(null)
  if (pipWindow && !pipWindow.isDestroyed()) {
    try {
      pipWindow.webContents.send('pip:disconnect')
    } catch {
      // ignore
    }
    pipWindow.destroy()
  }
  pipWindow = null
  pipRendererReady = false
  pipVisible = false
  pipAspect = 16 / 10
  pendingConnect = null
  link = idleLink()
  controlError = null
  if (emit) emitState()
}

function isOverPinnedPip(edge: Edge, xNorm: number, yNorm: number): boolean {
  if (!store.get().pipPinned || !pipVisible) return false
  const workArea = primaryWorkArea()
  const { bounds } = pipBoundsFor(store.get().pipWidth, workArea)
  const topNorm = (bounds.y - workArea.y) / Math.max(1, workArea.height)
  const leftNorm = (bounds.x - workArea.x) / Math.max(1, workArea.width)
  if (edge === 'right' || edge === 'left') return yNorm >= topNorm - 0.02
  if (edge === 'bottom' || edge === 'top') return xNorm >= leftNorm - 0.02
  return false
}

function handleCaptureEnter(edge: Edge, xNorm: number, yNorm: number): void {
  if (store.get().role !== 'controller' || controlling) return
  if (link.status !== 'live' || !link.mediaLive) return
  if (Date.now() - lastEnterAt < 350) return
  if (isOverPinnedPip(edge, xNorm, yNorm)) return
  // Left/right edges align the remote pointer by height (y). Top/bottom edges
  // align it by horizontal position (x), which the target reads as "y".
  const along = edge === 'top' || edge === 'bottom' ? xNorm : yNorm
  enterRemoteControl(edge, along)
}

function handleCaptureHotkey(action: 'release' | 'grow' | 'shrink'): void {
  if (action === 'release') {
    exitRemoteControl('hotkey')
    return
  }
  if (!controlling) return
  const current = store.get().pipWidth
  const step = Math.max(32, Math.round(current * 0.08))
  setPipWidth(current + (action === 'grow' ? step : -step), true)
}

function forwardRemoteInput(event: RemoteInputEvent): void {
  if (!controlling || !pipWindow || pipWindow.isDestroyed()) return
  pipWindow.webContents.send('pip:input', event)
}

function enterRemoteControl(edge: Edge, y: number): void {
  if (controlling) return
  if (!capture || !capture.isRunning()) {
    controlError = captureError ?? 'Input capture is not available on this computer.'
    emitState()
    return
  }
  if (link.status !== 'live' || !link.mediaLive) {
    controlError = 'The other screen is not ready yet. Give it a moment and try again.'
    emitState()
    return
  }
  if (!pipWindow || pipWindow.isDestroyed()) return
  lastEnterAt = Date.now()
  controlling = true
  controlError = null
  capture.setCaptured(true)
  showPip()
  const start: ControlStartEvent = { edge, y }
  pipWindow.webContents.send('pip:control-start', start)
  sendPipState()
  emitState()
}

function exitRemoteControl(reason: string, emit = true): void {
  if (!controlling) return
  controlling = false
  lastEnterAt = Date.now()
  capture?.setCaptured(false)
  if (pipWindow && !pipWindow.isDestroyed()) pipWindow.webContents.send('pip:control-end')
  const stillConnected = link.status === 'live'
  if (!(store.get().pipPinned && stillConnected)) hidePip()
  if (reason === 'return') armCapture()
  sendPipState()
  if (emit) emitState()
}

function setPipWidth(width: number, commit = true): number {
  if (!store) return PIP_DEFAULT_WIDTH
  const clamped = safePipWidth(width, primaryWorkArea())
  if (commit) store.update({ pipWidth: clamped })
  else store.setRuntime({ pipWidth: clamped })
  applyPipBounds()
  sendPipState()
  emitState()
  return clamped
}

function setPipPinned(pinned: boolean): void {
  store.update({ pipPinned: pinned })
  if (pinned) {
    if (link.status === 'live' && pipWindow && !pipWindow.isDestroyed()) showPip()
  } else if (!controlling) {
    hidePip()
  }
  sendPipState()
  emitState()
}

function connectToHost(raw: ConnectRequest): void {
  const address = String(raw?.address ?? '').trim().replace(/^wss?:\/\//i, '').replace(/\/.*$/, '')
  const port = Number(raw?.port ?? 47821)
  if (!address || address.length > 255 || /\s/.test(address)) throw new Error('Enter the Wi-Fi address shown on the other computer.')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a valid port number.')

  teardownControllerConnection(false)

  const pairedHosts = store.get().pairedHosts
  // A discovered host is matched by id; an address typed by hand (no hostId)
  // is matched by address and port so its saved token is reused too.
  const saved =
    (raw.hostId ? pairedHosts.find((item) => item.hostId === raw.hostId) : undefined) ??
    pairedHosts.find((item) => item.address === address && item.port === port)
  const code = typeof raw.code === 'string' ? raw.code.trim() : ''
  const useCode = Boolean(code) || !saved
  if (useCode && !/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code shown on the other computer.')

  const platform = normalizePlatform(raw.platform)
  const host: DeviceInfo = {
    id: raw.hostId ?? saved?.hostId ?? '',
    name: String(raw.name || saved?.name || (platform === 'darwin' ? 'Mac' : 'Windows PC')).slice(0, 80),
    platform,
  }
  const config: PipHostConfig = {
    hostId: host.id,
    name: host.name,
    platform,
    address,
    port,
    token: useCode ? null : (saved?.token ?? null),
    code: useCode ? code : null,
    client: deviceInfo(),
  }
  pendingConnect = { config, host, address, port, pairing: useCode, sent: false }
  link = {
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
  controlError = null
  emitState()
  void createPipWindow()
    .then(() => dispatchPendingConnect())
    .catch((error) => {
      link = { ...link, status: 'error', error: `Could not open the preview window: ${String(error)}`, errorCode: 'pip-failed' }
      emitState()
    })
}

function dispatchPendingConnect(): void {
  if (!pipRendererReady || !pendingConnect || pendingConnect.sent) return
  const win = pipWindow
  if (!win || win.isDestroyed()) return
  pendingConnect.sent = true
  win.webContents.send('pip:connect', { config: pendingConnect.config })
}

function handlePipLink(event: PipLinkEvent): void {
  if (!pendingConnect) return
  const status: LinkStatus = event.status
  if (status === 'live') {
    link = {
      ...link,
      status: 'live',
      error: null,
      errorCode: null,
      mediaLive: Boolean(event.mediaLive),
      video: event.video ?? link.video,
      host: link.host ?? pendingConnect.host,
      paired: link.paired || !pendingConnect.pairing,
    }
    if (event.video && event.video.width > 0 && event.video.height > 0) {
      pipAspect = event.video.width / event.video.height
      applyPipBounds()
    }
    armCapture()
    if (store.get().pipPinned && !controlling) showPip()
    sendPipState()
    emitState()
    return
  }
  if (status === 'error' || status === 'closed') {
    link = {
      ...link,
      status,
      error: event.error ?? (status === 'error' ? 'The connection failed.' : 'The connection closed.'),
      errorCode: event.errorCode ?? null,
      mediaLive: false,
    }
    capture?.setArmed(null)
    if (controlling) exitRemoteControl('link-lost', false)
    hidePip()
    emitState()
    return
  }
  link = { ...link, status, error: null, errorCode: null }
  emitState()
}

function handlePipPaired(event: PipPairedEvent): void {
  if (!pendingConnect) return
  if (typeof event.hostId !== 'string' || !event.hostId || typeof event.token !== 'string' || event.token.length < 32) return
  const fallbackName = pendingConnect.host.platform === 'darwin' ? 'Mac' : 'Windows PC'
  const hostName = String(event.hostName || pendingConnect.host.name || fallbackName).slice(0, 80)
  const record: PairedHost = {
    hostId: event.hostId,
    name: hostName,
    address: pendingConnect.address,
    port: pendingConnect.port,
    token: event.token,
  }
  store.mutate((draft) => {
    draft.pairedHosts = draft.pairedHosts.filter((item) => item.hostId !== record.hostId)
    draft.pairedHosts.push(record)
  })
  pendingConnect.config.hostId = record.hostId
  pendingConnect.config.token = event.token
  pendingConnect.config.code = null
  pendingConnect.host = {
    id: record.hostId,
    name: hostName,
    platform: normalizePlatform(event.platform),
  }
  pendingConnect.pairing = false
  link = { ...link, host: pendingConnect.host, paired: true }
  emitState()
}

function handlePipControlReturn(): void {
  if (!controlling) return
  exitRemoteControl('return')
}

/* ---------------------------------- Roles ---------------------------------- */

async function activateRole(): Promise<void> {
  const s = store.get()
  if (s.role === 'host') {
    capture?.setArmed(null)
    if (s.hostEnabled) await startHosting()
    else emitState()
  } else {
    enterControllerMode()
  }
}

async function setRole(role: Role): Promise<void> {
  if (role !== 'host' && role !== 'controller') return
  if (store.get().role === role) return
  hostingCleanupForRoleSwitch()
  if (role === 'host') {
    store.update({ role: 'host', hostEnabled: true })
    await startHosting()
  } else {
    store.update({ role: 'controller' })
    enterControllerMode()
  }
}

function hostingCleanupForRoleSwitch(): void {
  hostGeneration += 1
  discovery.stop()
  if (controlling) exitRemoteControl('role-change', false)
  teardownControllerConnection(false)
  capture?.setArmed(null)
  capture?.setCaptured(false)
  void hostServer.stop()
  targetController?.end()
  captureStatus = { status: 'idle', error: null }
  lastCaptureError = null
  hostError = null
}

async function refreshPermissions(): Promise<void> {
  if (!store) return
  try {
    const permissions = buildPermissions()
    const key = JSON.stringify(permissions)
    if (key === lastPermissionsKey) return
    lastPermissionsKey = key
    if (store.get().role === 'controller' && captureError && capture && !capture.isRunning()) {
      startControllerCapture()
    }
    emitState()
  } catch {
    // Permissions are unavailable before app ready.
  }
}

/* ----------------------------------- IPC ----------------------------------- */

function registerIpc(): void {
  ipcMain.handle('drift:bootstrap', () => publicState())

  ipcMain.handle('drift:set-role', async (_event, role: Role) => {
    await setRole(role)
  })

  ipcMain.handle('drift:set-edge', (_event, rawEdge: Edge) => {
    store.update({ edge: normalizeEdge(rawEdge) })
    armCapture()
    emitState()
  })

  ipcMain.handle('drift:set-pip-width', (_event, width: number, commit = true) => setPipWidth(Number(width), commit !== false))

  ipcMain.handle('drift:set-pip-pinned', (_event, pinned: boolean) => setPipPinned(Boolean(pinned)))

  ipcMain.handle('drift:set-device-name', (_event, rawName: string) => {
    const name = String(rawName ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!name) throw new Error('Enter a name for this computer.')
    store.update({ deviceName: name })
    if (store.get().role === 'host' && hostServer?.isRunning()) {
      discovery.startHost(deviceInfo(), store.get().tcpPort, store.get().discoveryPort)
    }
    emitState()
  })

  ipcMain.handle('drift:set-host-enabled', async (_event, enabled: boolean) => {
    store.update({ hostEnabled: Boolean(enabled) })
    if (store.get().role === 'host') {
      if (enabled) await startHosting()
      else await stopHosting()
    } else {
      emitState()
    }
  })

  ipcMain.handle('drift:regenerate-code', () => {
    let next = createPairingCode()
    while (next === store.get().pairingCode) next = createPairingCode()
    store.update({ pairingCode: next })
    emitState()
  })

  ipcMain.handle('drift:revoke-controller', (_event, id: string) => {
    if (typeof id === 'string') hostServer.revokeController(id)
    emitState()
  })

  ipcMain.handle('drift:disconnect-host', () => {
    hostServer.endActive('ended', 'The other computer ended this session.')
    emitState()
  })

  ipcMain.handle('drift:disconnect-controller', () => {
    teardownControllerConnection(true)
  })

  ipcMain.handle('drift:rescan', () => {
    discovery.rescan()
    emitState()
  })

  ipcMain.handle('drift:connect', (_event, request: ConnectRequest) => {
    connectToHost(request)
  })

  ipcMain.handle('drift:cancel-connect', () => {
    teardownControllerConnection(true)
  })

  ipcMain.handle('drift:take-control', () => {
    if (store.get().role !== 'controller') return
    enterRemoteControl(store.get().edge, 0.5)
  })

  ipcMain.handle('drift:return-to-pc', () => {
    exitRemoteControl('manual')
  })

  ipcMain.handle('drift:request-permission', async (_event, kind: PermissionKind) => {
    if (!IS_MAC) return
    if (kind === 'accessibility') {
      try {
        systemPreferences.isTrustedAccessibilityClient(true)
      } catch {
        await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility')
      }
    } else if (kind === 'screen') {
      // Calling getSources makes macOS list Drift in Screen Recording and
      // shows its prompt the first time. Do not let a slow call hold up the
      // System Settings window.
      try {
        await Promise.race([
          desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }),
          new Promise<void>((resolve) => setTimeout(resolve, 800)),
        ])
      } catch {
        // The prompt or settings page below is what matters.
      }
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
    }
    lastPermissionsKey = ''
    await refreshPermissions()
  })

  ipcMain.handle('drift:retry-capture', async () => {
    if (store.get().role !== 'controller' || !capture) return
    if (IS_MAC) {
      try {
        // Shows the macOS Accessibility prompt when Drift is not trusted yet.
        systemPreferences.isTrustedAccessibilityClient(true)
      } catch {
        // Best effort; the permission poll retries capture when trust changes.
      }
    }
    startControllerCapture()
    // Store the current permission key so the 1.5 s poll does not repeat this
    // attempt right away. A later permission change still triggers a retry.
    try {
      lastPermissionsKey = JSON.stringify(buildPermissions())
    } catch {
      lastPermissionsKey = ''
    }
    emitState()
  })

  ipcMain.handle('drift:restart-app', (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return
    // macOS applies changed Screen Recording and Accessibility grants only
    // when the app starts again. Clean up, then let Electron relaunch Drift.
    disposeAll()
    app.relaunch()
    app.releaseSingleInstanceLock()
    app.exit(0)
  })

  ipcMain.handle('drift:copy-text', (_event, text: string) => {
    clipboard.writeText(String(text ?? ''))
  })

  /* Target renderer (the Mac's main window) */
  ipcMain.on('host:signal', (event, data: SignalPayload) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return
    if (store.get().role !== 'host') return
    if (!data || (data.kind !== 'answer' && data.kind !== 'offer') || typeof data.sdp !== 'string') return
    if (data.kind === 'answer') hostServer.relaySignal({ kind: 'answer', sdp: data.sdp })
  })

  ipcMain.on('host:capture-status', (event, payload: { status: 'idle' | 'starting' | 'live' | 'error'; error?: string | null }) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return
    if (store.get().role !== 'host') return
    const status = payload?.status
    if (status !== 'idle' && status !== 'starting' && status !== 'live' && status !== 'error') return
    captureStatus = { status, error: status === 'error' ? String(payload.error ?? 'Screen capture failed.') : null }
    if (status === 'error') {
      lastCaptureError = captureStatus.error
      hostServer.notifyActive('capture-error', captureStatus.error ?? 'Screen capture failed.')
    } else if (status === 'starting' || status === 'live') {
      lastCaptureError = null
    }
    emitState()
  })

  /* Remote input applied on this Mac while a paired controller is in control */
  ipcMain.handle('host:control-start', (event, payload: { edge: Edge; y: number }) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return { ok: false, message: 'Invalid request.' }
    if (store.get().role !== 'host' || !hostServer.hasActive() || !targetController) {
      return { ok: false, reason: 'not-connected', message: 'No computer is connected.' }
    }
    const edge = normalizeEdge(payload?.edge)
    const y = Number.isFinite(Number(payload?.y)) ? Math.max(0, Math.min(1, Number(payload.y))) : 0.5
    const error = targetController.start({ edge, y })
    if (error) return { ok: false, reason: 'permission', message: error }
    hostServer.setControlling(true)
    emitState()
    return { ok: true }
  })

  ipcMain.handle('host:control-input', (event, rawEvent: RemoteInputEvent) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return 'ended'
    if (store.get().role !== 'host' || !hostServer.hasActive() || !targetController?.isActive()) return 'ended'
    const parsed = parseInputEvent(rawEvent)
    if (!parsed) return 'none'
    const result = targetController.apply(parsed)
    if (result === 'returned') {
      hostServer.setControlling(false)
      emitState()
      return 'returned'
    }
    return 'none'
  })

  ipcMain.handle('host:control-end', (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return
    if (store.get().role !== 'host') return
    targetController?.end()
    if (hostServer?.hasActive()) hostServer.setControlling(false)
    emitState()
  })

  /* PiP renderer (the controller's preview window) */
  ipcMain.on('pip:ready', (event) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    pipRendererReady = true
    sendPipState()
    dispatchPendingConnect()
  })

  ipcMain.on('pip:link', (event, payload: PipLinkEvent) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    if (!payload || typeof payload !== 'object') return
    handlePipLink(payload)
  })

  ipcMain.on('pip:paired', (event, payload: PipPairedEvent) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    handlePipPaired(payload)
  })

  ipcMain.on('pip:media-info', (event, width: number, height: number) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    const w = Number(width)
    const h = Number(height)
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w < 20000 && h < 20000) {
      link = { ...link, video: { width: w, height: h } }
      pipAspect = w / h
      applyPipBounds()
      emitState()
    }
  })

  ipcMain.on('pip:resize', (event, width: number, commit: boolean) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    setPipWidth(Number(width), Boolean(commit))
  })

  ipcMain.on('pip:toggle-pin', (event) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    setPipPinned(!store.get().pipPinned)
  })

  ipcMain.on('pip:hide', (event) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    setPipPinned(false)
  })

  ipcMain.on('pip:control-return', (event) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    handlePipControlReturn()
  })

  ipcMain.on('pip:control-denied', (event, reason: string, message: string) => {
    if (!pipWindow || event.sender !== pipWindow.webContents) return
    if (controlling) exitRemoteControl('denied')
    controlError = String(message || 'The other computer refused control. Check its permissions.')
    void reason
    emitState()
  })
}

/* -------------------------------- Lifecycle -------------------------------- */

function disposeAll(): void {
  if (cleanupDone) return
  cleanupDone = true
  if (permissionTimer) clearInterval(permissionTimer)
  permissionTimer = null
  try {
    capture?.setCaptured(false)
    capture?.dispose()
  } catch {
    // ignore
  }
  try {
    targetController?.end()
  } catch {
    // ignore
  }
  try {
    discovery?.stop()
  } catch {
    // ignore
  }
  try {
    void hostServer?.stop()
  } catch {
    // ignore
  }
  try {
    injector?.dispose()
  } catch {
    // ignore
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
})

app.on('before-quit', () => {
  disposeAll()
})

app.on('window-all-closed', () => {
  app.quit()
})

app.whenReady().then(async () => {
  if (!gotLock) return
  app.setAppUserModelId('com.driftkvm.app')
  store = new SettingsStore(join(app.getPath('userData'), 'settings.json'))
  setupSessionCapture()
  injector = createPlatformInjector()
  targetController = new TargetController(injector)
  discovery = new DiscoveryService({
    onHostsChanged: (hosts) => {
      discovered = hosts
      emitState()
    },
    onError: (message) => {
      console.warn('[drift] discovery warning:', message)
    },
  })
  wireHostServer()
  registerIpc()
  await createMainWindow()
  lastPermissionsKey = JSON.stringify(buildPermissions())
  permissionTimer = setInterval(() => {
    void refreshPermissions()
  }, 1500)
  await activateRole()
  emitState()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createMainWindow().then(() => activateRole())
  }
})

