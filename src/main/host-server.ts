import { randomUUID } from 'node:crypto'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type DeviceInfo,
  type PairedController,
  type ServerMessage,
  type SignalPayload,
} from '../shared/types'
import {
  authProof,
  createNonce,
  createToken,
  normalizePlatform,
  parseClientMessage,
  safeEqual,
} from '../shared/protocol'
import type { SettingsStore } from './settings'

interface Session {
  ws: WebSocket
  address: string
  nonce: string
  challengeAt: number
  authed: boolean
  isAlive: boolean
  client: DeviceInfo | null
  controlling: boolean
}

export interface HostServerOptions {
  store: SettingsStore
  hostInfo: () => DeviceInfo
  onChange: () => void
  onActiveClosed: () => void
}

const MAX_AUTH_FAILURES = 6
const AUTH_FAILURE_WINDOW_MS = 60_000
const CHALLENGE_TTL_MS = 15_000

function cleanAddress(address: string | undefined): string {
  if (!address) return 'unknown'
  return address.replace(/^::ffff:/, '')
}

function send(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message))
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Local WebSocket endpoint running on the shared Mac.
 *
 * The socket carries only the pairing handshake and WebRTC signalling. Screen
 * video and input events go over the encrypted peer-to-peer WebRTC session.
 */
export class HostServer {
  private wss: WebSocketServer | null = null
  private active: Session | null = null
  private heartbeat: NodeJS.Timeout | null = null
  private readonly authFailures = new Map<string, { count: number; resetAt: number }>()
  private running = false

  constructor(private readonly options: HostServerOptions) {}

  isRunning(): boolean {
    return this.running && this.wss !== null
  }

  async start(port: number): Promise<void> {
    await this.stop()
    const wss = new WebSocketServer({ port, host: '0.0.0.0', maxPayload: 300_000, clientTracking: true })
    await new Promise<void>((resolve, reject) => {
      const onListening = (): void => {
        wss.off('error', onError)
        resolve()
      }
      const onError = (error: Error): void => {
        wss.off('listening', onListening)
        reject(error)
      }
      wss.once('listening', onListening)
      wss.once('error', onError)
    }).catch((error) => {
      try {
        wss.close()
      } catch {
        // ignore
      }
      throw error
    })
    this.wss = wss
    this.running = true
    wss.on('connection', (ws, req) => this.handleConnection(ws, req.socket.remoteAddress))
    wss.on('error', (error) => {
      console.error('[drift] host server error:', error.message)
    })
    this.heartbeat = setInterval(() => this.heartbeatTick(), 10_000)
  }

  async stop(): Promise<void> {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = null
    const wss = this.wss
    this.wss = null
    this.running = false
    const hadActive = this.active !== null
    this.active = null
    if (wss) {
      for (const client of wss.clients) {
        try {
          client.terminate()
        } catch {
          // ignore
        }
      }
      await new Promise<void>((resolve) => {
        wss.close(() => resolve())
        // wss.close can wait forever when there are no connections and the server
        // never started listening; guard with a short timer.
        setTimeout(resolve, 300)
      })
    }
    if (hadActive) this.options.onActiveClosed()
    this.options.onChange()
  }

  hasActive(): boolean {
    return this.active !== null && this.active.ws.readyState === this.active.ws.OPEN
  }

  activeInfo(): { id: string; name: string; platform: DeviceInfo['platform']; address: string; controlling: boolean } | null {
    const active = this.active
    if (!active || !active.authed || !active.client || active.ws.readyState !== active.ws.OPEN) return null
    return {
      id: active.client.id,
      name: active.client.name,
      platform: active.client.platform,
      address: active.address,
      controlling: active.controlling,
    }
  }

  setControlling(controlling: boolean): void {
    if (this.active) {
      this.active.controlling = controlling
      this.options.onChange()
    }
  }

  /** Relay a WebRTC signalling payload to the connected controller. */
  relaySignal(payload: SignalPayload): void {
    const active = this.active
    if (!active || !active.authed) return
    send(active.ws, { type: 'signal', data: payload })
  }

  notifyActive(code: string, message: string): void {
    const active = this.active
    if (!active || !active.authed) return
    send(active.ws, { type: 'notice', code, message })
  }

  endActive(code = 'ended', message = 'The other computer ended this session.'): void {
    const active = this.active
    if (!active) return
    this.active = null
    send(active.ws, { type: 'error', code, message })
    try {
      active.ws.close(4002, code)
    } catch {
      // ignore
    }
    this.options.onActiveClosed()
    this.options.onChange()
  }

  private handleConnection(ws: WebSocket, remoteAddress: string | undefined): void {
    const address = cleanAddress(remoteAddress)
    const session: Session = {
      ws,
      address,
      nonce: createNonce(),
      challengeAt: Date.now(),
      authed: false,
      isAlive: true,
      client: null,
      controlling: false,
    }

    send(ws, {
      type: 'challenge',
      protocol: PROTOCOL_VERSION,
      nonce: session.nonce,
      host: this.options.hostInfo(),
      paired: false,
    })

    const challengeTimeout = setTimeout(() => {
      if (!session.authed) {
        send(ws, { type: 'error', code: 'timeout', message: 'Pairing timed out.' })
        ws.close(4008, 'timeout')
      }
    }, CHALLENGE_TTL_MS + 5000)

    ws.on('pong', () => {
      session.isAlive = true
    })

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        ws.close(4003, 'binary')
        return
      }
      const raw = data.toString()
      const message = parseClientMessage(raw)
      if (!message) {
        if (!session.authed) {
          send(ws, { type: 'error', code: 'bad-request', message: 'Invalid message.' })
        }
        return
      }
      void this.handleMessage(session, message).catch((error) => {
        console.error('[drift] host message error:', error)
        send(ws, { type: 'error', code: 'internal', message: 'Something went wrong.' })
      })
    })

    ws.on('close', () => {
      clearTimeout(challengeTimeout)
      const wasActive = this.active === session
      if (wasActive) {
        this.active = null
        this.options.onActiveClosed()
        this.options.onChange()
      }
    })

    ws.on('error', () => {
      // 'close' follows and cleans up
    })
  }

  private async handleMessage(session: Session, message: ClientMessage): Promise<void> {
    const ws = session.ws
    if (!session.authed) {
      if (message.type !== 'auth') {
        send(ws, { type: 'error', code: 'auth-required', message: 'Pair first.' })
        return
      }
      await this.authenticate(session, message.client, message.method, message.proof)
      return
    }
    if (this.active !== session) return
    if (message.type === 'signal') {
      this.onSignalFromController(message.data)
      return
    }
    if (message.type === 'ping') {
      send(ws, { type: 'pong', t: message.t })
    }
  }

  /** Hook wired by main to forward WebRTC offers/answers to the capture renderer. */
  onSignalFromController: (payload: SignalPayload) => void = () => undefined

  private async authenticate(session: Session, client: DeviceInfo, method: 'code' | 'token', proof: string): Promise<void> {
    const ws = session.ws
    const ip = session.address

    if (this.active && this.active.ws.readyState === this.active.ws.OPEN) {
      send(ws, { type: 'error', code: 'busy', message: 'Another computer is already connected to this computer.' })
      ws.close(4001, 'busy')
      return
    }

    if (Date.now() - session.challengeAt > CHALLENGE_TTL_MS) {
      send(ws, { type: 'error', code: 'expired', message: 'Pairing took too long. Try again.' })
      ws.close(4008, 'expired')
      return
    }

    const store = this.options.store
    const settings = store.get()
    const safeClient: DeviceInfo = {
      id: String(client.id).slice(0, 80),
      name: String(client.name || 'Computer').slice(0, 48),
      platform: normalizePlatform(client.platform),
    }
    // Pairing code is never sent over the wire: the client proves knowledge with
    // HMAC-SHA256(code, server nonce). Challenge nonces are single-use.
    const nonce = session.nonce
    let verified = false
    let issuedToken: string | null = null
    let resumed = false

    if (method === 'token') {
      const record = settings.pairedControllers.find((item) => item.id === safeClient.id)
      if (record) {
        const expected = await authProof(record.token, nonce)
        verified = safeEqual(expected, proof.toLowerCase())
        if (verified) resumed = true
      }
    } else {
      const failures = this.authFailures.get(ip)
      const now = Date.now()
      if (failures && failures.resetAt > now && failures.count >= MAX_AUTH_FAILURES) {
        send(ws, { type: 'error', code: 'rate-limited', message: 'Too many incorrect codes. Wait a minute and try again.' })
        ws.close(4029, 'rate-limited')
        return
      }
      const expected = await authProof(settings.pairingCode, nonce)
      verified = safeEqual(expected, proof.toLowerCase())
      if (!verified) {
        await delay(350)
      }
    }

    if (!verified) {
      if (method === 'code') {
        const now = Date.now()
        const current = this.authFailures.get(ip)
        if (!current || current.resetAt <= now) this.authFailures.set(ip, { count: 1, resetAt: now + AUTH_FAILURE_WINDOW_MS })
        else current.count += 1
        send(ws, { type: 'error', code: 'bad-code', message: 'That code did not match. Check the 6 digits on the other computer.' })
      } else {
        send(ws, { type: 'error', code: 'not-paired', message: 'This computer is no longer paired with the other computer. Pair again with the code.' })
      }
      // Allow a retry on the same socket with a fresh challenge.
      session.nonce = createNonce()
      session.challengeAt = Date.now()
      send(ws, { type: 'challenge', protocol: PROTOCOL_VERSION, nonce: session.nonce, host: this.options.hostInfo(), paired: false })
      return
    }

    if (method === 'code') {
      issuedToken = createToken()
      const now = Date.now()
      store.mutate((draft) => {
        draft.pairedControllers = draft.pairedControllers.filter((item) => item.id !== safeClient.id)
        draft.pairedControllers.push({
          id: safeClient.id,
          name: safeClient.name,
          platform: safeClient.platform,
          pairedAt: now,
          token: issuedToken as string,
        })
      })
    } else {
      store.mutate((draft) => {
        const record = draft.pairedControllers.find((item) => item.id === safeClient.id)
        if (record) {
          record.name = safeClient.name
          record.platform = safeClient.platform
        }
      })
    }

    session.authed = true
    session.client = safeClient
    session.controlling = false
    this.active = session
    send(ws, {
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      host: this.options.hostInfo(),
      token: issuedToken,
      resumed,
      sessionId: randomUUID(),
    })
    this.options.onChange()
  }

  pairedControllers(): PairedController[] {
    return this.options.store
      .get()
      .pairedControllers.map(({ id, name, platform, pairedAt }) => ({ id, name, platform, pairedAt }))
  }

  revokeController(id: string): void {
    this.options.store.mutate((draft) => {
      draft.pairedControllers = draft.pairedControllers.filter((item) => item.id !== id)
    })
    if (this.active?.client?.id === id) {
      this.endActive('revoked', 'This computer was removed from the other computer.')
    } else {
      this.options.onChange()
    }
  }

  private heartbeatTick(): void {
    const wss = this.wss
    if (!wss) return
    for (const ws of wss.clients) {
      // Session lookup is per-socket; track liveness on the websocket itself.
      const holder = ws as WebSocket & { __driftAlive?: boolean }
      if (holder.__driftAlive === false) {
        ws.terminate()
        continue
      }
      holder.__driftAlive = false
      try {
        ws.ping()
      } catch {
        // ignore
      }
      ws.once('pong', () => {
        holder.__driftAlive = true
      })
    }
  }
}
