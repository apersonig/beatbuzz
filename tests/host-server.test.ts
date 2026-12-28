import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { HostServer } from '../src/main/host-server'
import { SettingsStore } from '../src/main/settings'
import { authProof } from '../src/shared/protocol'
import type { ServerMessage, SignalPayload } from '../src/shared/types'

const HOST = { id: 'host-mac', name: 'Studio Mac', platform: 'darwin' as const }
const PC = { id: 'pc-1', name: 'Studio PC', platform: 'win32' as const }

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as AddressInfo).port
      srv.close(() => resolve(port))
    })
  })
}

class TestClient {
  readonly ws: WebSocket
  private readonly queue: ServerMessage[] = []
  private readonly waiters: Array<(message: ServerMessage) => void> = []
  readonly closed: Promise<{ code: number; reason: string }>

  constructor(port: number) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`)
    this.ws.on('message', (data) => {
      const message = JSON.parse(data.toString()) as ServerMessage
      const waiter = this.waiters.shift()
      if (waiter) waiter(message)
      else this.queue.push(message)
    })
    this.ws.on('error', () => undefined)
    this.closed = new Promise((resolve) => {
      this.ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() }))
    })
  }

  opened(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', reject)
    })
  }

  next(timeoutMs = 4000): Promise<ServerMessage> {
    const queued = this.queue.shift()
    if (queued) return Promise.resolve(queued)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for a server message')), timeoutMs)
      this.waiters.push((message) => {
        clearTimeout(timer)
        resolve(message)
      })
    })
  }

  send(message: unknown): void {
    this.ws.send(JSON.stringify(message))
  }

  auth(client: typeof PC, method: 'code' | 'token', proof: string): void {
    this.send({ type: 'auth', client, method, proof })
  }

  close(): void {
    try {
      this.ws.close()
    } catch {
      // already closed
    }
  }
}

const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop()
    if (fn) await fn()
  }
})

async function startServer(options: { pairingCode?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'drift-host-test-'))
  const store = new SettingsStore(join(dir, 'settings.json'))
  store.update({ pairingCode: options.pairingCode ?? '123456' })
  const onChange = vi.fn()
  const onActiveClosed = vi.fn()
  const port = await freePort()
  const server = new HostServer({ store, hostInfo: () => HOST, onChange, onActiveClosed })
  await server.start(port)
  cleanups.push(async () => {
    await server.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  return { server, store, port, onChange, onActiveClosed, dir }
}

function connect(port: number): TestClient {
  const client = new TestClient(port)
  cleanups.push(() => client.close())
  return client
}

describe('HostServer pairing and sessions', () => {
  it('pairs with the 6-digit code, issues a token and relays signals', async () => {
    const { server, store, port, onChange } = await startServer()
    const client = connect(port)
    await client.opened()

    const first = await client.next()
    expect(first).toMatchObject({ type: 'challenge', protocol: 1, host: HOST })
    if (first.type !== 'challenge') throw new Error('expected challenge')

    // Wrong code gets a clear error and a fresh challenge with a new nonce.
    client.auth(PC, 'code', await authProof('000000', first.nonce))
    const failure = await client.next()
    expect(failure).toMatchObject({ type: 'error', code: 'bad-code' })
    const second = await client.next()
    expect(second.type).toBe('challenge')
    if (second.type !== 'challenge') throw new Error('expected challenge')
    expect(second.nonce).not.toBe(first.nonce)

    // The code never travels over the wire: only its HMAC proof does.
    client.auth(PC, 'code', await authProof('123456', second.nonce))
    const welcome = await client.next()
    expect(welcome).toMatchObject({ type: 'welcome', protocol: 1, host: HOST, resumed: false, token: expect.stringMatching(/^[0-9a-f]{64}$/) })
    if (welcome.type !== 'welcome') throw new Error('expected welcome')

    // Token is stored for future connections; settings file is private.
    const record = store.get().pairedControllers[0]
    expect(record).toMatchObject({ id: 'pc-1', name: 'Studio PC', platform: 'win32', token: welcome.token })
    expect(statSync(join(store.path)).mode & 0o077).toBe(0)

    // A second computer is rejected while the first is connected.
    const busy = connect(port)
    await busy.opened()
    const busyChallenge = await busy.next()
    if (busyChallenge.type !== 'challenge') throw new Error('expected challenge')
    busy.auth({ id: 'pc-2', name: 'Other PC', platform: 'win32' }, 'code', await authProof('123456', busyChallenge.nonce))
    expect(await busy.next()).toMatchObject({ type: 'error', code: 'busy' })
    expect((await busy.closed).code).toBe(4001)
    expect(server.activeInfo()).toMatchObject({ id: 'pc-1', name: 'Studio PC', controlling: false })
    expect(onChange).toHaveBeenCalled()

    // WebRTC signalling is relayed both ways for authenticated clients only.
    const fromController = vi.fn()
    server.onSignalFromController = fromController
    const offer: SignalPayload = { kind: 'offer', sdp: 'v=0 offer' }
    client.send({ type: 'signal', data: offer })
    await vi.waitFor(() => expect(fromController).toHaveBeenCalledWith(offer))

    const answer: SignalPayload = { kind: 'answer', sdp: 'v=0 answer' }
    server.relaySignal(answer)
    expect(await client.next()).toEqual({ type: 'signal', data: answer })

    // Ending the session tells the controller and clears the active slot.
    server.endActive('ended', 'The other computer ended this session.')
    expect(await client.next()).toMatchObject({ type: 'error', code: 'ended' })
    expect(server.hasActive()).toBe(false)
    await client.closed
    expect(server.activeInfo()).toBeNull()
  })

  it('reconnects with the saved token and rejects unknown tokens', async () => {
    const { server, port } = await startServer()
    const first = connect(port)
    await first.opened()
    const challenge = await first.next()
    if (challenge.type !== 'challenge') throw new Error('expected challenge')
    first.auth(PC, 'code', await authProof('123456', challenge.nonce))
    const welcome = await first.next()
    if (welcome.type !== 'welcome' || !welcome.token) throw new Error('expected welcome with token')
    const token = welcome.token

    first.close()
    await first.closed
    await vi.waitFor(() => expect(server.hasActive()).toBe(false))

    // Saved token: no new token is issued, and the session resumes.
    const second = connect(port)
    await second.opened()
    const secondChallenge = await second.next()
    if (secondChallenge.type !== 'challenge') throw new Error('expected challenge')
    second.auth(PC, 'token', await authProof(token, secondChallenge.nonce))
    const resumed = await second.next()
    expect(resumed).toMatchObject({ type: 'welcome', resumed: true, token: null, host: HOST })
    expect(server.activeInfo()?.id).toBe('pc-1')

    second.close()
    await second.closed
    await vi.waitFor(() => expect(server.hasActive()).toBe(false))

    // A revoked/unpaired device gets not-paired plus a fresh challenge so it can
    // immediately switch to code pairing on the same socket.
    const stranger = connect(port)
    await stranger.opened()
    const c1 = await stranger.next()
    if (c1.type !== 'challenge') throw new Error('expected challenge')
    stranger.auth({ id: 'unknown-pc', name: 'Stranger', platform: 'win32' }, 'token', await authProof('f'.repeat(64), c1.nonce))
    expect(await stranger.next()).toMatchObject({ type: 'error', code: 'not-paired' })
    const c2 = await stranger.next()
    expect(c2.type).toBe('challenge')
  })

  it('revokes a paired controller and ends its live session', async () => {
    const { server, store, port } = await startServer()
    const client = connect(port)
    await client.opened()
    const challenge = await client.next()
    if (challenge.type !== 'challenge') throw new Error('expected challenge')
    client.auth(PC, 'code', await authProof('123456', challenge.nonce))
    await client.next()
    expect(store.get().pairedControllers).toHaveLength(1)

    server.revokeController('pc-1')
    expect(store.get().pairedControllers).toHaveLength(0)
    expect(await client.next()).toMatchObject({ type: 'error', code: 'revoked' })
    expect((await client.closed).reason).toBe('revoked')
    expect(server.hasActive()).toBe(false)
  })

  it('rate-limits repeated wrong codes from the same address', async () => {
    const { server, port } = await startServer()
    const client = connect(port)
    await client.opened()

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const challenge = await client.next(4000)
      if (challenge.type !== 'challenge') throw new Error(`expected challenge on attempt ${attempt}`)
      client.auth(PC, 'code', await authProof('999999', challenge.nonce))
      expect(await client.next(4000)).toMatchObject({ type: 'error', code: 'bad-code' })
    }
    const lastChallenge = await client.next(4000)
    if (lastChallenge.type !== 'challenge') throw new Error('expected final challenge')
    client.auth(PC, 'code', await authProof('123456', lastChallenge.nonce))
    expect(await client.next(4000)).toMatchObject({ type: 'error', code: 'rate-limited' })
    expect((await client.closed).code).toBe(4029)
    expect(server.hasActive()).toBe(false)
  }, 15000)

  it('ignores signalling before authentication', async () => {
    const { server, port } = await startServer()
    const hook = vi.fn()
    server.onSignalFromController = hook
    const client = connect(port)
    await client.opened()
    await client.next()
    client.send({ type: 'signal', data: { kind: 'offer', sdp: 'v=0' } })
    expect(await client.next()).toMatchObject({ type: 'error', code: 'auth-required' })
    expect(hook).not.toHaveBeenCalled()
  })
})
