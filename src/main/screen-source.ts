export interface ScreenSourceLike {
  id: string
  display_id?: string
  name?: string
}

export interface DisplayLike {
  id: number
}

/**
 * Pick the desktopCapturer source for the primary display.
 *
 * Match the primary display's id first. Electron 45 on Windows can return
 * screen sources with an empty display_id when the DirectX capturer is
 * unavailable; in that case the source order does not reliably follow
 * screen.getAllDisplays(), so keep the first screen instead of guessing.
 * Answering a display media request with no source makes Chromium reject
 * getDisplayMedia with the misleading error "Invalid capture constraints".
 */
export function pickScreenSource<T extends ScreenSourceLike>(sources: readonly T[], primary: DisplayLike): T | null {
  const first = sources[0]
  if (!first) return null
  const wantedId = String(primary.id)
  return sources.find((source) => Boolean(source.display_id) && source.display_id === wantedId) ?? first
}
