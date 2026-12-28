import type {
  AppState,
  ConnectRequest,
  Edge,
  LinkStatus,
  OSPlatform,
  PermissionKind,
  PipHostConfig,
  PipStateUpdate,
  RemoteInputEvent,
  Role,
  SignalPayload,
} from './types'

export interface ConnectEvent {
  config: PipHostConfig
}

export interface PipLinkEvent {
  status: LinkStatus
  error?: string | null
  errorCode?: string | null
  mediaLive?: boolean
  video?: { width: number; height: number } | null
}

export interface PipPairedEvent {
  hostId: string
  hostName: string
  platform: OSPlatform
  address: string
  port: number
  token: string
}

export interface ControlStartEvent {
  edge: Edge
  y: number
}

export interface DriftBridge {
  readonly isElectron: boolean
  readonly isDemo: boolean
  readonly platform: OSPlatform
  getBootstrap(): Promise<AppState>
  setRole(role: Role): Promise<void>
  setEdge(edge: Edge): Promise<void>
  setPipWidth(width: number, commit?: boolean): Promise<number>
  setPipPinned(pinned: boolean): Promise<void>
  setDeviceName(name: string): Promise<void>
  setHostEnabled(enabled: boolean): Promise<void>
  regenerateCode(): Promise<void>
  revokeController(id: string): Promise<void>
  disconnectController(): Promise<void>
  rescan(): Promise<void>
  connect(request: ConnectRequest): Promise<void>
  cancelConnect(): Promise<void>
  disconnectHost(): Promise<void>
  takeControl(): Promise<void>
  returnToPc(): Promise<void>
  requestPermission(kind: PermissionKind): Promise<void>
  /** Quit Drift and start it again (macOS applies changed permissions on launch). */
  restartApp(): Promise<void>
  retryCapture(): Promise<void>
  copyText(text: string): Promise<void>
  onState(callback: (state: AppState) => void): () => void
}

export interface HostCaptureStatus {
  status: 'idle' | 'starting' | 'live' | 'error'
  error?: string | null
}

export interface ControlResult {
  ok: boolean
  message?: string
  reason?: string
}

export interface DriftHostBridge {
  onSignal(callback: (payload: SignalPayload) => void): () => void
  onStopCapture(callback: () => void): () => void
  sendSignal(payload: SignalPayload): void
  sendCaptureStatus(payload: HostCaptureStatus): void
  controlStart(payload: ControlStartEvent): Promise<ControlResult>
  controlInput(event: RemoteInputEvent): Promise<'none' | 'returned' | 'ended'>
  controlEnd(): Promise<void>
}

export interface DriftPipBridge {
  ready(): void
  onConnect(callback: (event: ConnectEvent) => void): () => void
  onState(callback: (state: PipStateUpdate) => void): () => void
  onInput(callback: (event: RemoteInputEvent) => void): () => void
  onControlStart(callback: (event: ControlStartEvent) => void): () => void
  onControlEnd(callback: () => void): () => void
  onDisconnect(callback: () => void): () => void
  sendLink(event: PipLinkEvent): void
  sendPaired(event: PipPairedEvent): void
  sendControlReturn(): void
  sendControlDenied(reason: string, message: string): void
  sendMediaInfo(width: number, height: number): void
  sendResize(width: number, commit: boolean): void
  sendTogglePin(): void
  sendHide(): void
}

declare global {
  interface Window {
    drift?: DriftBridge
    driftHost?: DriftHostBridge
    driftPip?: DriftPipBridge
  }
}

export function isElectron(): boolean {
  return Boolean((globalThis as { drift?: DriftBridge }).drift?.isElectron)
}
