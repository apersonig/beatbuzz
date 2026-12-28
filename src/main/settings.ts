import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import {
  DISCOVERY_PORT,
  PIP_DEFAULT_WIDTH,
  PIP_MAX_WIDTH,
  PIP_MIN_WIDTH,
  TCP_PORT,
  type Edge,
  type OSPlatform,
  type PairedControllerRecord,
  type PairedHost,
  type Role,
  type StoredSettings,
} from '../shared/types'
import { createPairingCode, normalizeEdge, normalizePlatform } from '../shared/protocol'

export function currentPlatform(): OSPlatform {
  return normalizePlatform(process.platform)
}

export function defaultDeviceName(): string {
  const host = os.hostname().replace(/\.local$/i, '').trim()
  return (host || (process.platform === 'darwin' ? 'Mac' : 'PC')).slice(0, 40)
}

export function createDefaultSettings(): StoredSettings {
  return {
    deviceId: randomBytes(12).toString('hex'),
    deviceName: defaultDeviceName(),
    role: process.platform === 'darwin' ? 'host' : 'controller',
    edge: 'right',
    pipWidth: PIP_DEFAULT_WIDTH,
    pipPinned: false,
    hostEnabled: process.platform === 'darwin',
    pairingCode: createPairingCode(),
    tcpPort: TCP_PORT,
    tcpPortCustom: false,
    discoveryPort: DISCOVERY_PORT,
    pairedControllers: [],
    pairedHosts: [],
  }
}

function clampPipWidth(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return PIP_DEFAULT_WIDTH
  return Math.round(Math.max(PIP_MIN_WIDTH, Math.min(PIP_MAX_WIDTH, n)))
}

function sanitizePairedControllers(value: unknown): PairedControllerRecord[] {
  if (!Array.isArray(value)) return []
  const out: PairedControllerRecord[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Partial<PairedControllerRecord>
    if (typeof item.id !== 'string' || typeof item.token !== 'string' || item.token.length < 32) continue
    out.push({
      id: item.id.slice(0, 80),
      name: String(item.name ?? 'Paired device').slice(0, 80),
      platform: normalizePlatform(item.platform),
      pairedAt: Number.isFinite(item.pairedAt) ? Number(item.pairedAt) : Date.now(),
      token: item.token,
    })
  }
  return out.slice(-20)
}

function sanitizePairedHosts(value: unknown): PairedHost[] {
  if (!Array.isArray(value)) return []
  const out: PairedHost[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Partial<PairedHost>
    if (typeof item.hostId !== 'string' || typeof item.token !== 'string' || item.token.length < 32) continue
    const port = Number(item.port)
    out.push({
      hostId: item.hostId.slice(0, 80),
      name: String(item.name ?? 'Paired computer').slice(0, 80),
      address: String(item.address ?? '').slice(0, 255),
      port: Number.isInteger(port) && port > 0 && port < 65536 ? port : TCP_PORT,
      token: item.token,
    })
  }
  return out.slice(-20)
}

export class SettingsStore {
  readonly path: string
  private data: StoredSettings

  constructor(filePath: string) {
    this.path = filePath
    this.data = this.load()
  }

  get(): StoredSettings {
    return this.data
  }

  private load(): StoredSettings {
    const defaults = createDefaultSettings()
    if (!existsSync(this.path)) {
      this.data = defaults
      this.save()
      return defaults
    }
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<StoredSettings>
      const tcpPort = Number(raw.tcpPort)
      const discoveryPort = Number(raw.discoveryPort)
      const role: Role = raw.role === 'host' || raw.role === 'controller' ? raw.role : defaults.role
      const edge: Edge = normalizeEdge(raw.edge)
      const code = typeof raw.pairingCode === 'string' && /^\d{6}$/.test(raw.pairingCode) ? raw.pairingCode : defaults.pairingCode
      const merged: StoredSettings = {
        deviceId: typeof raw.deviceId === 'string' && /^[a-f0-9]{8,64}$/i.test(raw.deviceId) ? raw.deviceId : defaults.deviceId,
        deviceName:
          typeof raw.deviceName === 'string' && raw.deviceName.trim() ? raw.deviceName.trim().slice(0, 40) : defaults.deviceName,
        role,
        edge,
        pipWidth: clampPipWidth(raw.pipWidth),
        pipPinned: Boolean(raw.pipPinned),
        hostEnabled: typeof raw.hostEnabled === 'boolean' ? raw.hostEnabled : defaults.hostEnabled,
        pairingCode: code,
        tcpPort: Number.isInteger(tcpPort) && tcpPort > 1023 && tcpPort < 65536 ? tcpPort : defaults.tcpPort,
        tcpPortCustom: Boolean(raw.tcpPortCustom),
        discoveryPort: Number.isInteger(discoveryPort) && discoveryPort > 1023 && discoveryPort < 65536 ? discoveryPort : defaults.discoveryPort,
        pairedControllers: sanitizePairedControllers(raw.pairedControllers),
        pairedHosts: sanitizePairedHosts(raw.pairedHosts),
      }
      this.data = merged
      return merged
    } catch {
      this.data = defaults
      this.save()
      return defaults
    }
  }

  save(): void {
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const tmp = `${this.path}.tmp`
      writeFileSync(tmp, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, this.path)
    } catch (error) {
      console.error('[drift] could not save settings', error)
    }
  }

  update(patch: Partial<StoredSettings>): StoredSettings {
    this.data = { ...this.data, ...patch }
    this.save()
    return this.data
  }

  mutate(fn: (draft: StoredSettings) => void): StoredSettings {
    const draft: StoredSettings = { ...this.data }
    fn(draft)
    this.data = draft
    this.save()
    return this.data
  }

  /** Change values in memory without touching disk (used during live drags). */
  setRuntime(patch: Partial<StoredSettings>): StoredSettings {
    this.data = { ...this.data, ...patch }
    return this.data
  }

  persist(): void {
    this.save()
  }
}
