import dgram, { type RemoteInfo, type Socket } from 'node:dgram'
import {
  discoveryBroadcastTargets,
  listLanInterfaces,
} from './network'
import {
  discoveredFromPacket,
  makeAnnounce,
  makeDiscover,
  parseDiscoveryPacket,
  type DiscoveryPacket,
} from '../shared/protocol'
import type { DeviceInfo, DiscoveredHost } from '../shared/types'

type Mode = 'off' | 'host' | 'controller'

interface DiscoveryOptions {
  onHostsChanged?: (hosts: DiscoveredHost[]) => void
  onError?: (message: string) => void
}

const HOST_TTL_MS = 7500

/**
 * LAN discovery over UDP broadcast. Hosts answer `discover` packets and broadcast
 * a small announce packet every two seconds. No data leaves the local network.
 */
export class DiscoveryService {
  private socket: Socket | null = null
  private mode: Mode = 'off'
  private port = 0
  private hostInfo: DeviceInfo | null = null
  private tcpPort = 0
  private announceTimer: NodeJS.Timeout | null = null
  private scanTimer: NodeJS.Timeout | null = null
  private discovered = new Map<string, DiscoveredHost>()

  constructor(private readonly options: DiscoveryOptions = {}) {}

  isRunning(): boolean {
    return this.socket !== null
  }

  getMode(): Mode {
    return this.mode
  }

  startHost(host: DeviceInfo, tcpPort: number, discoveryPort: number): void {
    this.stop()
    this.mode = 'host'
    this.hostInfo = host
    this.tcpPort = tcpPort
    this.port = discoveryPort
    this.openSocket(discoveryPort, 'host')
  }

  startController(deviceId: string, discoveryPort: number, onHosts: (hosts: DiscoveredHost[]) => void): void {
    this.stop()
    this.mode = 'controller'
    this.port = discoveryPort
    this.controllerDeviceId = deviceId
    this.options.onHostsChanged = onHosts
    this.discovered.clear()
    this.openSocket(discoveryPort, 'controller')
  }

  private controllerDeviceId = ''

  private openSocket(port: number, mode: 'host' | 'controller'): void {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    this.socket = socket
    socket.on('error', (error) => {
      this.options.onError?.(error.message)
      try {
        socket.close()
      } catch {
        // already closed
      }
      if (this.socket === socket) this.socket = null
    })
    socket.on('message', (msg, rinfo) => this.handleMessage(msg, rinfo))
    socket.bind(port, '0.0.0.0', () => {
      if (this.socket !== socket) return
      try {
        socket.setBroadcast(true)
      } catch {
        // Some adapters do not support broadcast; multicast may still work via unicast replies.
      }
      if (mode === 'host') {
        this.announceNow()
        this.announceTimer = setInterval(() => this.announceNow(), 2000)
      } else {
        this.scanNow()
        // Drop hosts that stopped announcing so the list stays current.
        this.scanTimer = setInterval(() => {
          this.scanNow()
          this.prune()
        }, 2800)
      }
    })
  }

  rescan(): void {
    if (this.mode === 'host') {
      this.announceNow()
    } else if (this.mode === 'controller') {
      this.scanNow()
      this.options.onHostsChanged?.(this.snapshot())
    }
  }

  stop(): void {
    if (this.announceTimer) clearInterval(this.announceTimer)
    if (this.scanTimer) clearInterval(this.scanTimer)
    this.announceTimer = null
    this.scanTimer = null
    const socket = this.socket
    this.socket = null
    this.mode = 'off'
    if (socket) {
      try {
        socket.close()
      } catch {
        // already closed
      }
    }
  }

  private snapshot(): DiscoveredHost[] {
    return [...this.discovered.values()].sort((a, b) => b.lastSeen - a.lastSeen)
  }

  private announceNow(): void {
    const socket = this.socket
    if (!socket || !this.hostInfo || this.mode !== 'host') return
    const payload = Buffer.from(makeAnnounce(this.hostInfo, this.tcpPort))
    for (const target of discoveryBroadcastTargets()) {
      socket.send(payload, 0, payload.length, this.port, target, () => undefined)
    }
  }

  private scanNow(): void {
    const socket = this.socket
    if (!socket || this.mode !== 'controller') return
    const payload = Buffer.from(makeDiscover())
    for (const target of discoveryBroadcastTargets()) {
      socket.send(payload, 0, payload.length, this.port, target, () => undefined)
    }
  }

  private handleMessage(msg: Buffer, rinfo: RemoteInfo): void {
    if (msg.length > 2048) return
    const packet = parseDiscoveryPacket(msg.toString('utf8'))
    if (!packet) return
    if (this.mode === 'host') {
      if (packet.type === 'discover') this.replyToDiscover(rinfo)
      return
    }
    if (this.mode !== 'controller' || packet.type !== 'announce' || !packet.host) return
    if (packet.host.id === this.controllerDeviceId) return
    // Ignore loopback packets from another instance on this same machine only if the
    // host id matches this device. Same-LAN hosts are always accepted.
    this.acceptAnnounce(packet, rinfo)
  }

  private replyToDiscover(rinfo: RemoteInfo): void {
    const socket = this.socket
    if (!socket || !this.hostInfo) return
    const payload = Buffer.from(makeAnnounce(this.hostInfo, this.tcpPort))
    socket.send(payload, 0, payload.length, rinfo.port, rinfo.address, () => undefined)
  }

  private acceptAnnounce(packet: DiscoveryPacket, rinfo: RemoteInfo): void {
    // Prefer a routable private LAN address when the packet came through loopback
    // forwarding from the same interface list.
    let address = rinfo.address
    if (!address || address === '0.0.0.0') {
      const lan = listLanInterfaces()[0]
      if (!lan) return
      address = lan.address
    }
    const host = discoveredFromPacket(packet, address, false)
    if (!host) return
    const existing = this.discovered.get(host.id)
    const changed =
      !existing ||
      existing.address !== host.address ||
      existing.port !== host.port ||
      existing.name !== host.name ||
      existing.platform !== host.platform
    this.discovered.set(host.id, host)
    if (changed) this.options.onHostsChanged?.(this.snapshot())
  }

  private prune(): void {
    const now = Date.now()
    let changed = false
    for (const [id, host] of this.discovered) {
      if (now - host.lastSeen > HOST_TTL_MS) {
        this.discovered.delete(id)
        changed = true
      }
    }
    if (changed) this.options.onHostsChanged?.(this.snapshot())
  }
}
