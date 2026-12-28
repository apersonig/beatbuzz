import type { DriftHostBridge, HostCaptureStatus } from '@shared/api'
import { parseControlMessage } from '@shared/protocol'
import type { SignalPayload } from '@shared/types'
import { readableError, waitForIceGathering } from './webrtc'

/**
 * Runs in the main window while this device is sharing, on Windows or macOS.
 * It captures the primary display, answers the controller's WebRTC offer with a
 * video track, and applies incoming control messages from the encrypted data channel.
 */
export class HostCaptureSession {
  private readonly bridge: DriftHostBridge
  private readonly unsubs: Array<() => void> = []
  private pc: RTCPeerConnection | null = null
  private stream: MediaStream | null = null
  private dc: RTCDataChannel | null = null
  private queue: Promise<void> = Promise.resolve()
  private stopped = false
  private offerSeq = 0

  constructor(bridge: DriftHostBridge) {
    this.bridge = bridge
  }

  start(): void {
    this.stopped = false
    this.unsubs.push(this.bridge.onSignal((payload) => this.handleSignal(payload)))
    this.unsubs.push(this.bridge.onStopCapture(() => this.stopCapture()))
    this.bridge.sendCaptureStatus({ status: 'idle' })
  }

  dispose(): void {
    this.stopped = true
    for (const unsub of this.unsubs.splice(0)) unsub()
    this.stopCapture()
    this.sendStatus({ status: 'idle' })
  }

  private sendStatus(status: HostCaptureStatus): void {
    try {
      this.bridge.sendCaptureStatus(status)
    } catch {
      // window is closing
    }
  }

  private handleSignal(payload: SignalPayload): void {
    if (payload.kind !== 'offer') return
    const seq = ++this.offerSeq
    void this.handleOffer(payload.sdp, seq).catch((error) => {
      console.error('[drift] failed to answer controller offer', error)
      this.sendStatus({ status: 'error', error: readableError(error, 'Could not start the screen link.') })
    })
  }

  private async handleOffer(sdp: string, seq: number): Promise<void> {
    this.teardownPeer()
    this.sendStatus({ status: 'starting' })

    const pc = new RTCPeerConnection({ iceServers: [] })
    this.pc = pc
    pc.ondatachannel = (event) => {
      if (this.pc !== pc) return
      this.attachDataChannel(event.channel, pc)
    }
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return
      if (pc.connectionState === 'failed') {
        this.sendStatus({ status: 'error', error: 'The direct screen link failed. Check that both computers are still on Wi-Fi.' })
      }
    }

    let mediaError: string | null = null
    let stream: MediaStream | null = null
    try {
      stream = await this.ensureMedia()
    } catch (error) {
      mediaError = this.describeMediaError(error)
      console.error('[drift] display capture failed', error)
    }
    if (this.stopped || seq !== this.offerSeq || this.pc !== pc) return

    await pc.setRemoteDescription({ type: 'offer', sdp })
    if (stream) {
      const track = stream.getVideoTracks()[0]
      if (track) {
        pc.addTrack(track, stream)
        await this.tuneVideoSender(pc, track)
      }
    }
    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    await waitForIceGathering(pc)
    if (this.pc !== pc || seq !== this.offerSeq) return
    this.bridge.sendSignal({ kind: 'answer', sdp: pc.localDescription?.sdp ?? answer.sdp ?? '' })
    if (mediaError) {
      this.sendStatus({ status: 'error', error: mediaError })
    } else if (stream) {
      this.sendStatus({ status: 'live' })
    }
  }

  private describeMediaError(error: unknown): string {
    const name = (error as { name?: string })?.name
    if (name === 'NotAllowedError') {
      return 'Screen capture was blocked. Allow screen sharing for Drift (on a Mac: System Settings → Privacy & Security → Screen Recording), then reconnect.'
    }
    return readableError(error, 'Could not capture the screen.')
  }

  private async ensureMedia(): Promise<MediaStream> {
    if (this.stream && this.stream.active) return this.stream
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 30, max: 60 },
        width: { ideal: 2560 },
        height: { ideal: 1600 },
      } as MediaTrackConstraints,
      audio: false,
    })
    const track = stream.getVideoTracks()[0]
    if (track) {
      try {
        track.contentHint = 'detail'
      } catch {
        // contentHint is optional
      }
      track.addEventListener('ended', () => {
        if (this.stream === stream) {
          this.sendStatus({ status: 'error', error: 'Screen sharing stopped. Reconnect from the other computer to share again.' })
        }
      })
    }
    this.stream = stream
    return stream
  }

  private async tuneVideoSender(pc: RTCPeerConnection, track: MediaStreamTrack): Promise<void> {
    try {
      interface CodecLike {
        mimeType: string
      }
      const transceiver = pc.getTransceivers().find((item) => item.sender?.track === track)
      if (!transceiver || typeof RTCRtpSender.getCapabilities !== 'function') return
      const caps = RTCRtpSender.getCapabilities('video')
      if (!caps || !caps.codecs.length) return
      // Prefer H.264 when available: Macs encode it in hardware and it keeps text sharp.
      const h264 = caps.codecs.filter((codec: CodecLike) => codec.mimeType.toLowerCase() === 'video/h264')
      const others = caps.codecs.filter((codec: CodecLike) => codec.mimeType.toLowerCase() !== 'video/h264')
      const ordered = [...h264, ...others]
      if (h264.length) {
        try {
          transceiver.setCodecPreferences(ordered as RTCRtpCodec[])
        } catch {
          // keep default codec order
        }
      }
      const sender = transceiver.sender
      const params = sender.getParameters()
      if (!params.encodings || params.encodings.length === 0) params.encodings = [{}]
      params.encodings[0].maxBitrate = 12_000_000
      params.encodings[0].maxFramerate = 60
      params.degradationPreference = 'maintain-resolution'
      await sender.setParameters(params)
    } catch (error) {
      console.warn('[drift] could not tune video sender', error)
    }
  }

  private attachDataChannel(channel: RTCDataChannel, pc: RTCPeerConnection): void {
    this.dc = channel
    channel.onmessage = (event) => {
      const raw = typeof event.data === 'string' ? event.data : ''
      if (!raw || this.pc !== pc) return
      this.queue = this.queue
        .then(() => this.handleControl(raw, pc))
        .catch((error) => console.error('[drift] control message failed', error))
    }
    channel.onclose = () => {
      if (this.dc === channel) this.dc = null
    }
  }

  private async handleControl(raw: string, pc: RTCPeerConnection): Promise<void> {
    if (this.pc !== pc) return
    const parsed = parseControlMessage(raw)
    if (!parsed.ok) return
    const message = parsed.message
    switch (message.t) {
      case 'start': {
        if (!this.dc || this.dc.readyState !== 'open') return
        const result = await this.bridge.controlStart({ edge: message.edge, y: message.y })
        if (this.pc !== pc) return
        if (!result.ok) {
          this.sendControl({ t: 'denied', reason: result.reason ?? 'denied', message: result.message ?? 'The other computer refused control.' })
        }
        return
      }
      case 'input': {
        if (this.pc !== pc) return
        const result = await this.bridge.controlInput(message.ev)
        if (result === 'returned' && this.pc === pc) this.sendControl({ t: 'return' })
        return
      }
      case 'end': {
        await this.bridge.controlEnd()
        return
      }
      default:
        return
    }
  }

  private sendControl(message: unknown): void {
    if (this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(JSON.stringify(message))
      } catch {
        // channel closing
      }
    }
  }

  private stopCapture(): void {
    this.offerSeq += 1
    this.teardownPeer()
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop()
        } catch {
          // ignore
        }
      }
    }
    this.stream = null
    if (!this.stopped) this.sendStatus({ status: 'idle' })
  }

  private teardownPeer(): void {
    const dc = this.dc
    const pc = this.pc
    this.dc = null
    this.pc = null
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
  }
}
