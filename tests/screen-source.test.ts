import { describe, expect, it } from 'vitest'
import { pickScreenSource } from '../src/main/screen-source'

describe('pickScreenSource', () => {
  it('returns null when no screen source is available', () => {
    expect(pickScreenSource([], { id: 1 })).toBeNull()
  })

  it('matches the primary display by display_id', () => {
    const sources = [
      { id: 'screen:2:0', display_id: '2', name: 'Second' },
      { id: 'screen:1:0', display_id: '1', name: 'Primary' },
    ]
    expect(pickScreenSource(sources, { id: 1 })).toBe(sources[1])
  })

  it('falls back to the first screen when Windows returns empty display_id values for several displays', () => {
    const sources = [
      { id: 'screen:0:0', display_id: '', name: 'Screen 1' },
      { id: 'screen:1:0', display_id: '', name: 'Screen 2' },
    ]
    // Source order does not reliably follow screen.getAllDisplays(), so an
    // empty display_id must never cause an empty display-media reply.
    expect(pickScreenSource(sources, { id: 1206307202 })).toBe(sources[0])
  })

  it('ignores empty and mismatched display_id values', () => {
    const sources = [
      { id: 'screen:0:0', display_id: '', name: 'First' },
      { id: 'screen:1:0', display_id: '2', name: 'Second' },
    ]
    expect(pickScreenSource(sources, { id: 1 })).toBe(sources[0])
    expect(pickScreenSource(sources, { id: 2 })).toBe(sources[1])
  })
})
