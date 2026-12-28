export type Role = 'controller' | 'host'
export type Edge = 'left' | 'right' | 'top' | 'bottom'
export type OSPlatform = 'win32' | 'darwin' | 'linux' | 'other'

export const PROTOCOL_VERSION = 1
export const TCP_PORT = 47821
export const DISCOVERY_PORT = 47820
export const DISCOVERY_MAGIC = 'drift-kvm'
export const PIP_MIN_WIDTH = 280
export const PIP_MAX_WIDTH = 960
export const PIP_DEFAULT_WIDTH = 430
export const PIP_MARGIN = 16

export interface DeviceInfo {
  id: string
  name: string
  platform: OSPlatform
}

/** A Mac (or PC) that is visible on the local network. */
export interface DiscoveredHost {
  id: string
  name: string
  platform: OSPlatform
  address: string
  port: number
  paired: boolean
  lastSeen: number
}

export interface PairedController {
  id: string
  name: string
  platform: OSPlatform
  pairedAt: number
}

export interface PairedHost {
  hostId: string
  name: string
  address: string
  port: number
  token: string
}

export interface StoredSettings {
  deviceId: string
  deviceName: string
  role: Role
  edge: Edge
  pipWidth: number
  pipPinned: boolean
  hostEnabled: boolean
  pairingCode: string
  tcpPort: number
  tcpPortCustom: boolean
  discoveryPort: number
  pairedControllers: PairedControllerRecord[]
  pairedHosts: PairedHost[]
}

export interface PairedControllerRecord extends PairedController {
  token: string
}

/** Settings safe to send to the renderer (no tokens). */
export interface PublicSettings {
  deviceId: string
  deviceName: string
  role: Role
  edge: Edge
  pipWidth: number
  pipPinned: boolean
  tcpPort: number
  discoveryPort: number
  pairedHosts: Array<{ hostId: string; name: string; address: string; port: number }>
}

export type PermissionState = 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown'

export interface Permissions {
  screen: PermissionState
  accessibility: boolean
  inputHooks: boolean
}

export interface HostState {
  enabled: boolean
  running: boolean
  error: string | null
  code: string
  addresses: string[]
  port: number
  controllers: PairedController[]
  activeController: { id: string; name: string; platform: OSPlatform; address: string; controlling: boolean } | null
  capture: { status: 'idle' | 'starting' | 'live' | 'error'; error: string | null }
}

export type LinkStatus = 'idle' | 'pairing' | 'connecting' | 'live' | 'error' | 'closed'

export interface ControllerLink {
  status: LinkStatus
  host: DeviceInfo | null
  address: string | null
  port: number | null
  error: string | null
  errorCode: string | null
  mediaLive: boolean
  video: { width: number; height: number } | null
  paired: boolean
}

export interface ControllerState {
  scanning: boolean
  discovered: DiscoveredHost[]
  link: ControllerLink
  controlling: boolean
  pinned: boolean
  pipVisible: boolean
  captureError: string | null
  controlError: string | null
}

export interface AppState {
  platform: OSPlatform
  version: string
  device: DeviceInfo
  settings: PublicSettings
  permissions: Permissions
  host: HostState
  controller: ControllerState
  network: { addresses: string[] }
}

/* ----------------------------- Wire protocol ----------------------------- */

export type AuthMethod = 'code' | 'token'

export interface AuthProof {
  client: DeviceInfo
  method: AuthMethod
  proof: string
}

export type SignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }

export type ClientMessage =
  | { type: 'auth'; client: DeviceInfo; method: AuthMethod; proof: string }
  | { type: 'signal'; data: SignalPayload }
  | { type: 'ping'; t: number }

export type ServerMessage =
  | { type: 'challenge'; protocol: number; nonce: string; host: DeviceInfo; paired: boolean }
  | {
      type: 'welcome'
      protocol: number
      host: DeviceInfo
      token: string | null
      resumed: boolean
      sessionId: string
    }
  | { type: 'signal'; data: SignalPayload }
  | { type: 'notice'; code: string; message: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; t: number }

export type MouseButton = 'left' | 'right' | 'middle'

/** Input events are sent over the encrypted WebRTC data channel. */
export type RemoteInputEvent =
  | { type: 'move'; dx: number; dy: number }
  | { type: 'button'; button: MouseButton; action: 'down' | 'up' }
  | { type: 'wheel'; deltaX: number; deltaY: number }
  | { type: 'key'; code: string; action: 'down' | 'up' }

export type ControlChannelMessage =
  | { t: 'start'; edge: Edge; y: number }
  | { t: 'end' }
  | { t: 'input'; ev: RemoteInputEvent }
  | { t: 'return' }
  | { t: 'ready' }
  | { t: 'denied'; reason: string; message: string }
  | { t: 'release-modifiers' }

/* ------------------------------ PiP plumbing ----------------------------- */

export interface PipHostConfig {
  hostId: string
  name: string
  platform: OSPlatform
  address: string
  port: number
  token: string | null
  code: string | null
  client: DeviceInfo
}

export interface PipMediaInfo {
  width: number
  height: number
}

export interface PipStateUpdate {
  active: boolean
  pinned: boolean
  linkStatus: LinkStatus
  hostName: string | null
  error: string | null
}

export interface ConnectRequest {
  hostId: string | null
  name: string
  platform: OSPlatform
  address: string
  port: number
  code?: string
}

export interface AuthConfig {
  nonce: string
  host: DeviceInfo
  paired: boolean
}

export type PermissionKind = 'screen' | 'accessibility'
