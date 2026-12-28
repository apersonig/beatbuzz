/** Wait until ICE gathering finishes, or resolve after the timeout with whatever candidates exist. */
export function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      pc.removeEventListener('icegatheringstatechange', onState)
      resolve()
    }
    const onState = (): void => {
      if (pc.iceGatheringState === 'complete') finish()
    }
    const timer = setTimeout(finish, timeoutMs)
    pc.addEventListener('icegatheringstatechange', onState)
  })
}

/** Build a WebSocket URL from a bare host address and port. */
export function socketUrl(address: string, port: number): string {
  let host = address.trim()
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  const formatted = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  return `ws://${formatted}:${port}`
}

export function readableError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error.trim()) return error
  return fallback
}
