import { contextBridge, ipcRenderer } from 'electron'
import type {
  ControlStartEvent,
  DriftBridge,
  DriftHostBridge,
  DriftPipBridge,
  PipLinkEvent,
  PipPairedEvent,
} from '../shared/api'
import type {
  AppState,
  ConnectRequest,
  Edge,
  OSPlatform,
  PermissionKind,
  RemoteInputEvent,
  Role,
  SignalPayload,
} from '../shared/types'

function on<T extends unknown[]>(channel: string, callback: (...args: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => {
    callback(...(args as T))
  }
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

function platformName(): OSPlatform {
  if (process.platform === 'darwin') return 'darwin'
  if (process.platform === 'win32') return 'win32'
  if (process.platform === 'linux') return 'linux'
  return 'other'
}

const drift: DriftBridge = {
  isElectron: true,
  isDemo: false,
  platform: platformName(),
  getBootstrap: () => ipcRenderer.invoke('drift:bootstrap') as Promise<AppState>,
  setRole: (role: Role) => ipcRenderer.invoke('drift:set-role', role) as Promise<void>,
  setEdge: (edge: Edge) => ipcRenderer.invoke('drift:set-edge', edge) as Promise<void>,
  setPipWidth: (width: number, commit = true) => ipcRenderer.invoke('drift:set-pip-width', width, commit) as Promise<number>,
  setPipPinned: (pinned: boolean) => ipcRenderer.invoke('drift:set-pip-pinned', pinned) as Promise<void>,
  setDeviceName: (name: string) => ipcRenderer.invoke('drift:set-device-name', name) as Promise<void>,
  setHostEnabled: (enabled: boolean) => ipcRenderer.invoke('drift:set-host-enabled', enabled) as Promise<void>,
  regenerateCode: () => ipcRenderer.invoke('drift:regenerate-code') as Promise<void>,
  revokeController: (id: string) => ipcRenderer.invoke('drift:revoke-controller', id) as Promise<void>,
  disconnectController: () => ipcRenderer.invoke('drift:disconnect-controller') as Promise<void>,
  rescan: () => ipcRenderer.invoke('drift:rescan') as Promise<void>,
  connect: (request: ConnectRequest) => ipcRenderer.invoke('drift:connect', request) as Promise<void>,
  cancelConnect: () => ipcRenderer.invoke('drift:cancel-connect') as Promise<void>,
  disconnectHost: () => ipcRenderer.invoke('drift:disconnect-host') as Promise<void>,
  takeControl: () => ipcRenderer.invoke('drift:take-control') as Promise<void>,
  returnToPc: () => ipcRenderer.invoke('drift:return-to-pc') as Promise<void>,
  requestPermission: (kind: PermissionKind) => ipcRenderer.invoke('drift:request-permission', kind) as Promise<void>,
  restartApp: () => ipcRenderer.invoke('drift:restart-app') as Promise<void>,
  retryCapture: () => ipcRenderer.invoke('drift:retry-capture') as Promise<void>,
  copyText: (text: string) => ipcRenderer.invoke('drift:copy-text', text) as Promise<void>,
  onState: (callback: (state: AppState) => void) => on<[AppState]>('app:state', callback),
}

const driftHost: DriftHostBridge = {
  onSignal: (callback: (payload: SignalPayload) => void) => on<[SignalPayload]>('host:signal', callback),
  onStopCapture: (callback: () => void) => on<[]>('host:stop-capture', callback),
  sendSignal: (payload: SignalPayload) => ipcRenderer.send('host:signal', payload),
  sendCaptureStatus: (payload) => ipcRenderer.send('host:capture-status', payload),
  controlStart: (payload: ControlStartEvent) =>
    ipcRenderer.invoke('host:control-start', payload) as Promise<{ ok: boolean; message?: string; reason?: string }>,
  controlInput: (event: RemoteInputEvent) =>
    ipcRenderer.invoke('host:control-input', event) as Promise<'none' | 'returned' | 'ended'>,
  controlEnd: () => ipcRenderer.invoke('host:control-end') as Promise<void>,
}

const driftPip: DriftPipBridge = {
  ready: () => ipcRenderer.send('pip:ready'),
  onConnect: (callback) => on('pip:connect', callback),
  onState: (callback) => on('pip:state', callback),
  onInput: (callback) => on('pip:input', callback),
  onControlStart: (callback) => on('pip:control-start', callback),
  onControlEnd: (callback) => on('pip:control-end', callback),
  onDisconnect: (callback) => on('pip:disconnect', callback),
  sendLink: (event: PipLinkEvent) => ipcRenderer.send('pip:link', event),
  sendPaired: (event: PipPairedEvent) => ipcRenderer.send('pip:paired', event),
  sendControlReturn: () => ipcRenderer.send('pip:control-return'),
  sendControlDenied: (reason: string, message: string) => ipcRenderer.send('pip:control-denied', reason, message),
  sendMediaInfo: (width: number, height: number) => ipcRenderer.send('pip:media-info', width, height),
  sendResize: (width: number, commit: boolean) => ipcRenderer.send('pip:resize', width, commit),
  sendTogglePin: () => ipcRenderer.send('pip:toggle-pin'),
  sendHide: () => ipcRenderer.send('pip:hide'),
}

contextBridge.exposeInMainWorld('drift', drift)
contextBridge.exposeInMainWorld('driftHost', driftHost)
contextBridge.exposeInMainWorld('driftPip', driftPip)
