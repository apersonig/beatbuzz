import os from 'node:os'

export interface LanInterface {
  name: string
  address: string
  netmask: string
  broadcast: string
}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0) >>> 0
}

function intToIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.')
}

export function broadcastFor(address: string, netmask: string): string {
  const ip = ipv4ToInt(address)
  const mask = ipv4ToInt(netmask)
  return intToIpv4((ip | (~mask >>> 0)) >>> 0)
}

function isPrivate(ip: string): boolean {
  return ip.startsWith('192.168.') || ip.startsWith('10.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
}

function interfaceScore(name: string): number {
  const lower = name.toLowerCase()
  if (/^(docker|br-|veth|vmnet|vbox|utun|tun|tap|zt|tailscale|ham)/.test(lower)) return 20
  if (/wi-?fi|wlan|wireless|wlp|en0|wl/.test(lower)) return 0
  if (/ethernet|eth|en\d/.test(lower)) return 1
  return 5
}

export function listLanInterfaces(): LanInterface[] {
  const result: LanInterface[] = []
  const interfaces = os.networkInterfaces()
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      if (entry.address.startsWith('169.254.')) continue
      result.push({
        name,
        address: entry.address,
        netmask: entry.netmask,
        broadcast: broadcastFor(entry.address, entry.netmask),
      })
    }
  }
  return result.sort((a, b) => {
    const pa = isPrivate(a.address) ? 0 : 10
    const pb = isPrivate(b.address) ? 0 : 10
    return pa + interfaceScore(a.name) - (pb + interfaceScore(b.name))
  })
}

/** All distinct broadcast targets for LAN discovery. */
export function discoveryBroadcastTargets(): string[] {
  const targets = new Set<string>()
  for (const iface of listLanInterfaces()) {
    if (iface.broadcast && iface.broadcast !== '255.255.255.255') targets.add(iface.broadcast)
  }
  targets.add('255.255.255.255')
  return [...targets]
}

/** Friendly local IPv4 addresses for display in the UI. */
export function localAddresses(): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const iface of listLanInterfaces()) {
    if (seen.has(iface.address)) continue
    seen.add(iface.address)
    out.push(iface.address)
  }
  return out.slice(0, 4)
}
