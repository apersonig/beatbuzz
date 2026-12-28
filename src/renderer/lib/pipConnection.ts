import type { PipLinkEvent, PipPairedEvent } from '@shared/api'
import {
  authProof,
  parseControlMessage,
  parseServerMessage,
} from '@shared/protocol'
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type Edge,
  type PipHostConfig,
  type RemoteInputEvent,
  type ServerMessage,
} from '@shared/types'
import { socketUrl, waitForIceGathering } from './webrtc'

export interface PipConnectionHandlers {
  onLink(event: PipLinkEvent): void
  onPaired(event: PipPairedEvent): void
  onVideo(stream: MediaStream | null): void
  onVideoReady(width: number, height: number): void
  onHostName(name: string): void
  onControlReturn(): void
  onControlDenied(reason: string, message: string): void
}

/**
 * Lives in the lightweight PiP window. It owns the authenticated WebSocket for
 * signalling and the peer-to-peer connection that carries encrypted video and input.
 */
export class PipConnection {
  private readonly handlers: PipConnectionHandlers
  private ws: WebSocket | null = null
  private pc: RTCPeerConnection | null = null
  private dc: RTCDataChannel | null = null
  private config: PipHostConfig | null = null
  private generation = 0
  private authAttempted = false
  private welcomed = false
  private failed = false
  private dcOpen = false
  private frameSeen = false
  private liveReported = false
  private videoSize: { width: number; height: number } | null = null
  private trackSize: { width: number; height: number } | null = null
  private liveTimer: number | null = null
  private pendingStart: { edge: Edge; y: number } | null = null

  constructor(handlers: PipConnectionHandlers) {
    this.handlers = handlers
  }

  connect(config: PipHostConfig): void {
    this.disconnect()
    const gen = ++this.generation
    this.config = config
    this.authAttempted = false
    this.welcomed = false
    this.failed = false
    this.dcOpen = false
    this.frameSeen = false
    this.liveReported = false
    this.videoSize = null
    this.trackSize = null
    this.pendingStart = null
    this.handlers.onHostName(config.name)
    this.handlers.onLink({ status: config.token ? 'connecting' : 'pairing' })

    let ws: WebSocket
    try {
      ws = new WebSocket(socketUrl(config.address, config.port))
    } catch {
      this.fail(gen, 'network', 'That Wi-Fi address does not look right. Check it and try again.', 'error')
      return
    }
    this.ws = ws
    ws.onmessage = (event) => {
      if (gen !== this.generation) return
      const raw = typeof event.data === 'string' ? event.data : ''
      const message = parseServerMessage(raw)
      if (message) void this.handleServerMessage(gen, message)
    }
    ws.onclose = () => {
      if (gen !== this.generation || this.failed) return
      if (this.welcomed) {
        this.fail(gen, 'connection-lost', 'The connection to the other computer was lost.', 'closed')
      } else {
        this.fail(gen, 'network', 'Could not reach the other computer. Check that Drift is open on it and both computers use the same Wi-Fi.', 'error')
      }
    }
    ws.onerror = () => {
      // onclose follows and reports the failure.
    }
  }

  disconnect(): void {
    this.generation += 1
    this.failed = true
    this.closeTransport()
    this.handlers.onVideo(null)
  }

  /** Called by the video element whenever a frame is decoded. */
  markFrame(width: number, height: number): void {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return
    this.frameSeen = true
    if (!this.videoSize || this.videoSize.width !== width || this.videoSize.height !== height) {
      this.videoSize = { width, height }
      this.handlers.onVideoReady(width, height)
    }
    this.maybeReportLive()
  }

  sendInput(event: RemoteInputEvent): void {
    this.sendControl({ t: 'input', ev: event }, false)
  }

  sendControlStart(edge: Edge, y: number): void {
    const message = { t: 'start', edge, y }
    if (this.dc && this.dc.readyState === 'open') {
      this.sendControl(message, false)
    } else {
      this.pendingStart = { edge, y }
    }
  }

  sendControlEnd(): void {
    this.pendingStart = null
    this.sendControl({ t: 'end' }, false)
  }

  private sendControl(message: unknown, queue: boolean): void {
    if (!this.dc || this.dc.readyState !== 'open') {
      if (queue) this.pendingStart = null
      return
    }
    try {
      this.dc.send(JSON.stringify(message))
    } catch {
      // The channel is closing; the main process will see the link drop.
    }
  }

  private sendWs(message: ClientMessage): void {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify(message))
  }

  private async handleServerMessage(gen: number, message: ServerMessage): Promise<void> {
    switch (message.type) {
      case 'challenge': {
        if (this.authAttempted) return
        if (message.protocol !== PROTOCOL_VERSION) {
          this.fail(gen, 'version', 'Drift is a different version on these two computers. Update both and try again.', 'error')
          return
        }
        const config = this.config
        if (!config) return
        const secret = config.token ?? config.code
        if (!secret) {
          this.fail(gen, 'missing-code', 'Pair with the 6-digit code shown on the other computer.', 'error')
          return
        }
        this.authAttempted = true
        const proof = await authProof(secret, message.nonce)
        if (gen !== this.generation) return
        this.sendWs({
          type: 'auth',
          client: config.client,
          method: config.token ? 'token' : 'code',
          proof,
        })
        return
      }
      case 'welcome': {
        if (gen !== this.generation || !this.config) return
        this.welcomed = true
        this.handlers.onHostName(message.host.name)
        if (message.token && !this.config.token) {
          this.config.token = message.token
          this.config.code = null
          this.handlers.onPaired({
            hostId: message.host.id,
            hostName: message.host.name,
            platform: message.host.platform,
            address: this.config.address,
            port: this.config.port,
            token: message.token,
          })
        }
        this.handlers.onLink({ status: 'connecting' })
        void this.startPeer(gen).catch((error) => {
          console.error('[drift] peer setup failed', error)
          this.fail(gen, 'media-failed', 'Could not open the encrypted screen link.', 'error')
        })
        return
      }
      case 'signal': {
        if (gen !== this.generation || message.data.kind !== 'answer') return
        const pc = this.pc
        if (!pc) return
        try {
          await pc.setRemoteDescription({ type: 'answer', sdp: message.data.sdp })
        } catch (error) {
          console.error('[drift] bad answer', error)
          this.fail(gen, 'media-failed', 'Could not open the encrypted screen link.', 'error')
        }
        return
      }
      case 'notice': {
        if (gen !== this.generation) return
        if (message.code === 'capture-error') {
          this.fail(gen, 'capture-error', message.message ?? 'The other computer could not capture its screen.', 'error')
        }
        return
      }
      case 'error': {
        if (gen !== this.generation) return
        const status = message.code === 'ended' || message.code === 'revoked' ? 'closed' : 'error'
        this.fail(gen, message.code, message.message, status)
        return
      }
      default:
        return
    }
  }

  private async startPeer(gen: number): Promise<void> {
    if (gen !== this.generation) return
    const pc = new RTCPeerConnection({ iceServers: [] })
    this.pc = pc
    pc.onconnectionstatechange = () => {
      if (gen !== this.generation || this.pc !== pc) return
      if (pc.connectionState === 'failed') {
        this.fail(gen, 'media-failed', 'The direct screen link failed. Check that both computers are still on Wi-Fi.', 'error')
      }
    }

    const dc = pc.createDataChannel('control', { ordered: true })
    this.dc = dc
    dc.onopen = () => {
      if (gen !== this.generation || this.dc !== dc) return
      this.dcOpen = true
      if (this.pendingStart) {
        const start = this.pendingStart
        this.pendingStart = null
        this.sendControl({ t: 'start', ...start }, false)
      }
      this.maybeReportLive()
    }
    dc.onclose = () => {
      if (this.dc === dc) this.dcOpen = false
    }
    dc.onmessage = (event) => {
      if (gen !== this.generation) return
      const raw = typeof event.data === 'string' ? event.data : ''
      const parsed = parseControlMessage(raw)
      if (!parsed.ok) return
      if (parsed.message.t === 'return') this.handlers.onControlReturn()
      else if (parsed.message.t === 'denied') this.handlers.onControlDenied(parsed.message.reason, parsed.message.message)
    }

    pc.addTransceiver('video', { direction: 'recvonly' })
    pc.ontrack = (event) => {
      if (gen !== this.generation || this.pc !== pc) return
      const track = event.track
      const stream = event.streams[0] ?? new MediaStream([track])
      this.handlers.onVideo(stream)
      try {
        const settings = typeof track.getSettings === 'function' ? track.getSettings() : null
        if (settings?.width && settings?.height) this.trackSize = { width: settings.width, height: settings.height }
      } catch {
        // Track settings are optional.
      }
      // A video track can exist before frames arrive (for example while a Mac
      // permission prompt is still open). Frames are confirmed in markFrame()
      // by the video element or by the stats watcher below.
    }

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await waitForIceGathering(pc)
    if (gen !== this.generation || this.pc !== pc) return
    this.sendWs({
      type: 'signal',
      data: { kind: 'offer', sdp: pc.localDescription?.sdp ?? offer.sdp ?? '' },
    })
    this.startLivenessWatch(gen, pc)
  }

  /**
   * The preview window starts hidden, and a hidden window may not paint video
   * frames, so requestVideoFrameCallback can stay silent even while media is
   * flowing. Poll the receiver's WebRTC stats as well: decoded video frames
   * prove the link is live and wake the main process without waiting for paint.
   */
  private startLivenessWatch(gen: number, pc: RTCPeerConnection): void {
    this.stopLivenessWatch()
    if (typeof window === 'undefined') return
    this.liveTimer = window.setInterval(() => {
      if (gen !== this.generation || this.pc !== pc || this.liveReported) {
        this.stopLivenessWatch()
        return
      }
      void pc
        .getStats()
        .then((report) => {
          if (gen !== this.generation || this.pc !== pc || this.liveReported) return
          const inbound: Array<Record<string, unknown>> = []
          report.forEach((entry) => inbound.push(entry as unknown as Record<string, unknown>))
          let best: { frames: number; width: number; height: number } | null = null
          for (const stat of inbound) {
            if (stat.type !== 'inbound-rtp') continue
            const kind = stat.kind ?? stat.mediaType
            if (kind !== 'video') continue
            const frames = Number(stat.framesDecoded ?? stat.framesReceived ?? 0)
            const width = Number(stat.frameWidth ?? 0)
            const height = Number(stat.frameHeight ?? 0)
            if (Number.isFinite(frames) && frames > 0 && (!best || frames > best.frames)) {
              best = { frames, width, height }
            }
          }
          if (!best) return
          const dims =
            (best.width > 0 && best.height > 0 ? { width: best.width, height: best.height } : null) ??
            this.trackSize ??
            this.videoSize
          if (dims) this.markFrame(dims.width, dims.height)
        })
        .catch(() => undefined)
    }, 500)
  }

  private stopLivenessWatch(): void {
    if (this.liveTimer !== null) {
      window.clearInterval(this.liveTimer)
      this.liveTimer = null
    }
  }

  private maybeReportLive(): void {
    if (this.liveReported || !this.dcOpen || !this.frameSeen || !this.videoSize) return
    this.liveReported = true
    this.handlers.onLink({
      status: 'live',
      mediaLive: true,
      video: { width: this.videoSize.width, height: this.videoSize.height },
    })
  }

  private fail(gen: number, code: string, message: string, status: 'error' | 'closed'): void {
    if (gen !== this.generation || this.failed) return
    this.failed = true
    this.closeTransport()
    this.handlers.onVideo(null)
    this.handlers.onLink({ status, error: message, errorCode: code, mediaLive: false, video: null })
  }

  private closeTransport(): void {
    const dc = this.dc
    const pc = this.pc
    const ws = this.ws
    this.stopLivenessWatch()
    this.dc = null
    this.pc = null
    this.ws = null
    this.dcOpen = false
    this.frameSeen = false
    this.liveReported = false
    this.videoSize = null
    this.trackSize = null
    this.pendingStart = null
    try {
      dc?.close()
    } catch {
      // ignore
    }
    try {
      pc?.close()
    } catch {
      // ignore
    }
    try {
      ws?.close()
    } catch {
      // ignore
    }
  }
}
