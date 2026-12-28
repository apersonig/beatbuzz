import { describe, expect, it } from 'vitest'
import {
  authProof,
  bytesToHex,
  createNonce,
  createPairingCode,
  createToken,
  discoveredFromPacket,
  hexToBytes,
  makeAnnounce,
  makeDiscover,
  normalizeEdge,
  normalizePlatform,
  parseClientMessage,
  parseControlMessage,
  parseDiscoveryPacket,
  parseInputEvent,
  parseServerMessage,
  safeEqual,
} from '../src/shared/protocol'

const HOST = { id: 'mac-1', name: 'Studio Mac', platform: 'darwin' as const }
const CLIENT = { id: 'pc-1', name: 'Studio PC', platform: 'win32' as const }

describe('crypto helpers', () => {
  it('computes the documented HMAC-SHA256 proof', async () => {
    // RFC 4231 style check with a simple ASCII key/message.
    const proof = await authProof('123456', 'nonce-abc')
    expect(proof).toMatch(/^[0-9a-f]{64}$/)
    // Same inputs always give the same proof; a different secret does not.
    expect(await authProof('123456', 'nonce-abc')).toBe(proof)
    expect(await authProof('123457', 'nonce-abc')).not.toBe(proof)
    expect(await authProof('123456', 'nonce-abd')).not.toBe(proof)
  })

  it('compares proofs without leaking length mismatches', () => {
    expect(safeEqual('abcd', 'abcd')).toBe(true)
    expect(safeEqual('abcd', 'abce')).toBe(false)
    expect(safeEqual('abcd', 'abc')).toBe(false)
  })

  it('generates 6-digit codes, tokens and nonces', () => {
    for (let i = 0; i < 50; i += 1) expect(createPairingCode()).toMatch(/^\d{6}$/)
    expect(createToken()).toMatch(/^[0-9a-f]{64}$/)
    expect(createNonce()).toMatch(/^[0-9a-f]{32}$/)
    expect(new Set(Array.from({ length: 20 }, () => createPairingCode())).size).toBeGreaterThan(1)
  })

  it('round-trips hex', () => {
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe('000fff')
    expect(Array.from(hexToBytes('000fff') ?? [])).toEqual([0, 15, 255])
    expect(hexToBytes('xyz')).toBeNull()
    expect(hexToBytes('abc')).toBeNull()
  })
})

describe('normalizers', () => {
  it('normalizes edges and platforms safely', () => {
    expect(normalizeEdge('left')).toBe('left')
    expect(normalizeEdge('top')).toBe('top')
    expect(normalizeEdge('bottom')).toBe('bottom')
    expect(normalizeEdge('right')).toBe('right')
    expect(normalizeEdge('sideways')).toBe('right')
    expect(normalizeEdge(null)).toBe('right')
    expect(normalizePlatform('darwin')).toBe('darwin')
    expect(normalizePlatform('win32')).toBe('win32')
    expect(normalizePlatform('linux')).toBe('linux')
    expect(normalizePlatform('amiga')).toBe('other')
  })
})

describe('discovery packets', () => {
  it('accepts a valid announce and keeps the observed address', () => {
    const packet = parseDiscoveryPacket(makeAnnounce(HOST, 47821))
    expect(packet).not.toBeNull()
    const host = discoveredFromPacket(packet!, '192.168.1.42', false, 1000)
    expect(host).toEqual({
      id: 'mac-1',
      name: 'Studio Mac',
      platform: 'darwin',
      address: '192.168.1.42',
      port: 47821,
      paired: false,
      lastSeen: 1000,
    })
  })

  it('accepts a discover probe', () => {
    expect(parseDiscoveryPacket(makeDiscover())?.type).toBe('discover')
  })

  it('rejects wrong magic, version, ports and junk', () => {
    expect(parseDiscoveryPacket(JSON.stringify({ magic: 'other', v: 1, type: 'discover' }))).toBeNull()
    expect(parseDiscoveryPacket(JSON.stringify({ magic: 'drift-kvm', v: 2, type: 'discover' }))).toBeNull()
    expect(parseDiscoveryPacket(JSON.stringify({ magic: 'drift-kvm', v: 1, type: 'announce', host: HOST, port: 0 }))).toBeNull()
    expect(parseDiscoveryPacket(JSON.stringify({ magic: 'drift-kvm', v: 1, type: 'announce', host: HOST, port: 70000 }))).toBeNull()
    expect(parseDiscoveryPacket(JSON.stringify({ magic: 'drift-kvm', v: 1, type: 'announce', host: { name: 'no id' }, port: 1 }))).toBeNull()
    expect(parseDiscoveryPacket('not json')).toBeNull()
    expect(parseDiscoveryPacket('null')).toBeNull()
  })

  it('clamps oversized host names and unknown platforms', () => {
    const packet = parseDiscoveryPacket(
      JSON.stringify({ magic: 'drift-kvm', v: 1, type: 'announce', host: { id: 'x', name: 'n'.repeat(300), platform: 'beos' }, port: 47821 }),
    )
    expect(packet?.host?.name.length).toBe(80)
    expect(packet?.host?.platform).toBe('other')
  })
})

describe('client and server message validation', () => {
  const proof = 'a'.repeat(64)

  it('validates auth messages', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'auth', client: CLIENT, method: 'code', proof }))).toMatchObject({ type: 'auth', method: 'code' })
    expect(parseClientMessage(JSON.stringify({ type: 'auth', client: CLIENT, method: 'code', proof: 'short' }))).toBeNull()
    expect(parseClientMessage(JSON.stringify({ type: 'auth', client: CLIENT, method: 'magic', proof }))).toBeNull()
    expect(parseClientMessage(JSON.stringify({ type: 'auth', client: { id: '', name: 'x' }, method: 'code', proof }))).toBeNull()
    expect(parseClientMessage('{bad')).toBeNull()
  })

  it('validates signals and pings', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'signal', data: { kind: 'offer', sdp: 'v=0' } }))).toMatchObject({ type: 'signal' })
    expect(parseClientMessage(JSON.stringify({ type: 'signal', data: { kind: 'offer', sdp: '' } }))).toBeNull()
    expect(parseClientMessage(JSON.stringify({ type: 'signal', data: { kind: 'pranswer', sdp: 'v=0' } }))).toBeNull()
    expect(parseClientMessage(JSON.stringify({ type: 'ping', t: 42 }))).toEqual({ type: 'ping', t: 42 })
    expect(parseClientMessage(JSON.stringify({ type: 'ping', t: '42' }))).toBeNull()
    expect(parseClientMessage(JSON.stringify({ type: 'unknown' }))).toBeNull()
  })

  it('validates server messages', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'challenge', protocol: 1, nonce: 'n', host: HOST, paired: false }))).toMatchObject({ type: 'challenge' })
    expect(parseServerMessage(JSON.stringify({ type: 'challenge', nonce: 'n', host: HOST }))).toBeNull()
    expect(
      parseServerMessage(JSON.stringify({ type: 'welcome', protocol: 1, host: HOST, token: 'abc', resumed: false, sessionId: 's1' })),
    ).toMatchObject({ type: 'welcome', token: 'abc' })
    expect(parseServerMessage(JSON.stringify({ type: 'welcome', protocol: 1, host: HOST }))).toBeNull()
    expect(parseServerMessage(JSON.stringify({ type: 'error', code: 'bad-code', message: 'x'.repeat(600) }))?.type).toBe('error')
    const long = parseServerMessage(JSON.stringify({ type: 'error', code: 'bad-code', message: 'x'.repeat(600) }))
    expect(long?.type === 'error' && long.message.length).toBe(400)
    expect(parseServerMessage(JSON.stringify({ type: 'notice', code: 'capture-error' }))).toBeNull()
    expect(parseServerMessage('[]')).toBeNull()
  })
})

describe('input and control messages', () => {
  it('clamps dangerous input values and rejects malformed events', () => {
    expect(parseInputEvent({ type: 'move', dx: 99999, dy: -99999 })).toEqual({ type: 'move', dx: 4000, dy: -4000 })
    expect(parseInputEvent({ type: 'move', dx: 'x', dy: 1 })).toBeNull()
    expect(parseInputEvent({ type: 'button', button: 'left', action: 'down' })).toEqual({ type: 'button', button: 'left', action: 'down' })
    expect(parseInputEvent({ type: 'button', button: 'extra', action: 'down' })).toBeNull()
    expect(parseInputEvent({ type: 'wheel', deltaX: 500, deltaY: -500 })).toEqual({ type: 'wheel', deltaX: 100, deltaY: -100 })
    expect(parseInputEvent({ type: 'key', code: 'KeyA', action: 'down' })).toEqual({ type: 'key', code: 'KeyA', action: 'down' })
    expect(parseInputEvent({ type: 'key', code: 'k'.repeat(40), action: 'down' })).toBeNull()
    expect(parseInputEvent({ type: 'key', code: 'KeyA', action: 'press' })).toBeNull()
    expect(parseInputEvent(null)).toBeNull()
  })

  it('parses control channel messages', () => {
    const start = parseControlMessage(JSON.stringify({ t: 'start', edge: 'bogus', y: 5 }))
    expect(start).toEqual({ ok: true, message: { t: 'start', edge: 'right', y: 1 } })
    expect(parseControlMessage(JSON.stringify({ t: 'start', edge: 'left', y: -2 }))).toEqual({ ok: true, message: { t: 'start', edge: 'left', y: 0 } })
    expect(parseControlMessage(JSON.stringify({ t: 'end' }))).toEqual({ ok: true, message: { t: 'end' } })
    expect(parseControlMessage(JSON.stringify({ t: 'return' }))).toEqual({ ok: true, message: { t: 'return' } })
    expect(parseControlMessage(JSON.stringify({ t: 'input', ev: { type: 'move', dx: 2, dy: 3 } }))).toEqual({
      ok: true,
      message: { t: 'input', ev: { type: 'move', dx: 2, dy: 3 } },
    })
    expect(parseControlMessage(JSON.stringify({ t: 'input', ev: { type: 'move', dx: 'a' } }))).toEqual({ ok: false })
    expect(parseControlMessage(JSON.stringify({ t: 'denied', reason: 'permission', message: 'No.' }))).toEqual({
      ok: true,
      message: { t: 'denied', reason: 'permission', message: 'No.' },
    })
    expect(parseControlMessage(JSON.stringify({ t: 'start', edge: 'left' }))).toEqual({ ok: false })
    expect(parseControlMessage('nope')).toEqual({ ok: false })
  })
})
