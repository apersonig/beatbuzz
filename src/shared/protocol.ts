import {
  DISCOVERY_MAGIC,
  PROTOCOL_VERSION,
  type AuthConfig,
  type AuthProof,
  type ClientMessage,
  type DeviceInfo,
  type DiscoveredHost,
  type Edge,
  type OSPlatform,
  type RemoteInputEvent,
  type ServerMessage,
  type SignalPayload,
} from './types'

export function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0')
  return out
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

export function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount)
  globalThis.crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

export function createPairingCode(): string {
  const limit = 1_000_000
  const max = Math.floor(0x1_0000_0000 / limit) * limit
  const buf = new Uint32Array(1)
  let value = 0
  do {
    globalThis.crypto.getRandomValues(buf)
    value = buf[0]
  } while (value >= max)
  return String(value % limit).padStart(6, '0')
}

export function createToken(): string {
  return randomHex(32)
}

export function createNonce(): string {
  return randomHex(16)
}

/** HMAC-SHA-256(secret, nonce) as lowercase hex. Works in Node and the browser. */
export async function authProof(secret: string, nonce: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(nonce))
  return bytesToHex(new Uint8Array(sig))
}

/** Constant-time string compare for hex proofs. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function normalizePlatform(value: unknown): OSPlatform {
  if (value === 'win32' || value === 'darwin' || value === 'linux') return value
  return 'other'
}

export function normalizeEdge(value: unknown): Edge {
  return value === 'left' || value === 'top' || value === 'bottom' ? value : 'right'
}

/* -------------------------------- Discovery ------------------------------- */

export interface DiscoveryPacket {
  magic: typeof DISCOVERY_MAGIC
  v: number
  type: 'announce' | 'discover'
  host?: DeviceInfo
  port?: number
}

export function makeAnnounce(host: DeviceInfo, port: number): string {
  return JSON.stringify({ magic: DISCOVERY_MAGIC, v: PROTOCOL_VERSION, type: 'announce', host, port })
}

export function makeDiscover(): string {
  return JSON.stringify({ magic: DISCOVERY_MAGIC, v: PROTOCOL_VERSION, type: 'discover' })
}

export function parseDiscoveryPacket(raw: string): DiscoveryPacket | null {
  try {
    const data = JSON.parse(raw) as Partial<DiscoveryPacket>
    if (data.magic !== DISCOVERY_MAGIC || data.v !== PROTOCOL_VERSION) return null
    if (data.type === 'discover') return { magic: DISCOVERY_MAGIC, v: PROTOCOL_VERSION, type: 'discover' }
    if (data.type !== 'announce' || !data.host || typeof data.host !== 'object') return null
    const host = data.host as Partial<DeviceInfo>
    if (typeof host.id !== 'string' || typeof host.name !== 'string' || host.id.length > 80) return null
    const port = Number(data.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null
    return {
      magic: DISCOVERY_MAGIC,
      v: PROTOCOL_VERSION,
      type: 'announce',
      host: {
        id: host.id.slice(0, 80),
        name: String(host.name).slice(0, 80),
        platform: normalizePlatform(host.platform),
      },
      port,
    }
  } catch {
    return null
  }
}

export function discoveredFromPacket(packet: DiscoveryPacket, address: string, paired: boolean, now = Date.now()): DiscoveredHost | null {
  if (packet.type !== 'announce' || !packet.host || !packet.port) return null
  return { ...packet.host, address, port: packet.port, paired, lastSeen: now }
}

/* ---------------------------- Message validation --------------------------- */

function isDeviceInfo(value: unknown): value is DeviceInfo {
  if (!value || typeof value !== 'object') return false
  const d = value as Partial<DeviceInfo>
  return typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 80 && typeof d.name === 'string' && d.name.length <= 80
}

export function parseClientMessage(raw: string): ClientMessage | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return null
    if (data.type === 'auth') {
      if (!isDeviceInfo(data.client)) return null
      if (data.method !== 'code' && data.method !== 'token') return null
      if (typeof data.proof !== 'string' || !/^[0-9a-f]{64}$/i.test(data.proof)) return null
      const parsed: AuthProof = { client: data.client, method: data.method, proof: data.proof }
      return { type: 'auth', ...parsed }
    }
    if (data.type === 'signal') {
      const payload = parseSignal(data.data)
      if (!payload) return null
      return { type: 'signal', data: payload }
    }
    if (data.type === 'ping' && typeof data.t === 'number') return { type: 'ping', t: data.t }
    return null
  } catch {
    return null
  }
}

function parseSignal(value: unknown): SignalPayload | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Partial<SignalPayload> & { sdp?: unknown }
  if (typeof data.sdp !== 'string' || !data.sdp.length || data.sdp.length > 200_000) return null
  if (data.kind === 'offer' || data.kind === 'answer') return { kind: data.kind, sdp: data.sdp }
  return null
}

export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return null
    switch (data.type) {
      case 'challenge': {
        if (typeof data.nonce !== 'string' || typeof data.protocol !== 'number' || !isDeviceInfo(data.host)) return null
        return {
          type: 'challenge',
          protocol: data.protocol,
          nonce: data.nonce,
          host: data.host,
          paired: Boolean(data.paired),
        }
      }
      case 'welcome': {
        if (typeof data.protocol !== 'number' || !isDeviceInfo(data.host) || typeof data.sessionId !== 'string') return null
        return {
          type: 'welcome',
          protocol: data.protocol,
          host: data.host,
          token: typeof data.token === 'string' ? data.token : null,
          resumed: Boolean(data.resumed),
          sessionId: data.sessionId,
        }
      }
      case 'signal': {
        const payload = parseSignal(data.data)
        return payload ? { type: 'signal', data: payload } : null
      }
      case 'notice':
        return typeof data.code === 'string' && typeof data.message === 'string'
          ? { type: 'notice', code: data.code, message: data.message.slice(0, 400) }
          : null
      case 'error':
        return typeof data.code === 'string' && typeof data.message === 'string'
          ? { type: 'error', code: data.code, message: data.message.slice(0, 400) }
          : null
      case 'pong':
        return typeof data.t === 'number' ? { type: 'pong', t: data.t } : null
      default:
        return null
    }
  } catch {
    return null
  }
}

const BUTTONS = new Set(['left', 'right', 'middle'])

export function parseInputEvent(value: unknown): RemoteInputEvent | null {
  if (!value || typeof value !== 'object') return null
  const ev = value as Record<string, unknown>
  if (ev.type === 'move') {
    const dx = Number(ev.dx)
    const dy = Number(ev.dy)
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null
    return { type: 'move', dx: Math.max(-4000, Math.min(4000, dx)), dy: Math.max(-4000, Math.min(4000, dy)) }
  }
  if (ev.type === 'button') {
    if (!BUTTONS.has(String(ev.button)) || (ev.action !== 'down' && ev.action !== 'up')) return null
    return { type: 'button', button: ev.button as 'left' | 'right' | 'middle', action: ev.action }
  }
  if (ev.type === 'wheel') {
    const deltaX = Number(ev.deltaX)
    const deltaY = Number(ev.deltaY)
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return null
    return {
      type: 'wheel',
      deltaX: Math.max(-100, Math.min(100, deltaX)),
      deltaY: Math.max(-100, Math.min(100, deltaY)),
    }
  }
  if (ev.type === 'key') {
    if (typeof ev.code !== 'string' || ev.code.length > 32 || (ev.action !== 'down' && ev.action !== 'up')) return null
    return { type: 'key', code: ev.code, action: ev.action }
  }
  return null
}

export function parseControlMessage(raw: string): ControlMessageParse {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>
    if (!data || typeof data !== 'object' || typeof data.t !== 'string') return { ok: false }
    switch (data.t) {
      case 'start':
        if (typeof data.edge !== 'string' || typeof data.y !== 'number') return { ok: false }
        return { ok: true, message: { t: 'start', edge: normalizeEdge(data.edge), y: Math.max(0, Math.min(1, data.y)) } }
      case 'end':
        return { ok: true, message: { t: 'end' } }
      case 'input': {
        const ev = parseInputEvent(data.ev)
        return ev ? { ok: true, message: { t: 'input', ev } } : { ok: false }
      }
      case 'return':
        return { ok: true, message: { t: 'return' } }
      case 'ready':
        return { ok: true, message: { t: 'ready' } }
      case 'denied':
        return { ok: true, message: { t: 'denied', reason: String(data.reason ?? 'denied'), message: String(data.message ?? 'Control was denied.') } }
      case 'release-modifiers':
        return { ok: true, message: { t: 'release-modifiers' } }
      default:
        return { ok: false }
    }
  } catch {
    return { ok: false }
  }
}

export type ControlMessageParse =
  | { ok: true; message: import('./types').ControlChannelMessage }
  | { ok: false }

export function authConfigFromChallenge(message: Extract<ServerMessage, { type: 'challenge' }>): AuthConfig {
  return { nonce: message.nonce, host: message.host, paired: message.paired }
}
