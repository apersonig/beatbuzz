import { useCallback, useEffect, useRef, useState } from 'react'
import { Minus, Pin, PinOff, Plus, X } from 'lucide-react'
import type { DriftBridge } from '@shared/api'
import type { AppState } from '@shared/types'
import { joinClasses, keyCombo } from '../lib/ui'
import { MockRemoteScreen, type MockCursor } from './MockRemoteScreen'

interface Props {
  state: AppState
  bridge: DriftBridge
}

/** Browser-demo equivalent of the real always-on-top preview window. */
export function DemoPip({ state, bridge }: Props) {
  const { controller, settings } = state
  const link = controller.link
  const [cursor, setCursor] = useState<MockCursor>({ x: 5, y: 50 })
  const [resizing, setResizing] = useState(false)
  const active = controller.controlling
  const host = link.host
  const keys = keyCombo(state.platform)
  const width = settings.pipWidth
  const wasActive = useRef(false)

  useEffect(() => {
    if (active && !wasActive.current) setCursor({ x: 5, y: 50 })
    wasActive.current = active
  }, [active])

  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select')) return
      let dx = 0
      let dy = 0
      if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') dx = -3
      else if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'd') dx = 3
      else if (event.key === 'ArrowUp' || event.key.toLowerCase() === 'w') dy = -3
      else if (event.key === 'ArrowDown' || event.key.toLowerCase() === 's') dy = 3
      if (!dx && !dy) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      event.preventDefault()
      setCursor((prev) => ({
        x: Math.max(2, Math.min(96, prev.x + dx)),
        y: Math.max(4, Math.min(92, prev.y + dy)),
      }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  const stepWidth = useCallback(
    (direction: 1 | -1) => {
      const step = Math.max(28, Math.round(width * 0.08))
      void bridge.setPipWidth(width + step * direction, true)
    },
    [bridge, width],
  )

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLSpanElement>) => {
      if (active) return
      event.preventDefault()
      event.stopPropagation()
      const target = event.currentTarget
      const startX = event.screenX
      const startWidth = width
      let latest = startWidth
      try {
        target.setPointerCapture(event.pointerId)
      } catch {
        // ignore
      }
      setResizing(true)
      const onMove = (moveEvent: PointerEvent): void => {
        latest = Math.max(280, Math.round(startWidth + (moveEvent.screenX - startX)))
        void bridge.setPipWidth(latest, false)
      }
      const onUp = (): void => {
        setResizing(false)
        void bridge.setPipWidth(latest, true)
        target.removeEventListener('pointermove', onMove)
        target.removeEventListener('pointerup', onUp)
        target.removeEventListener('pointercancel', onUp)
      }
      target.addEventListener('pointermove', onMove)
      target.addEventListener('pointerup', onUp)
      target.addEventListener('pointercancel', onUp)
    },
    [active, bridge, width],
  )

  if (!host) return null

  return (
    <div
      className={joinClasses('demo-pip', active && 'is-active', resizing && 'is-resizing')}
      style={{ width: `min(${width}px, calc(100vw - 40px))` }}
      role="dialog"
      aria-label={`${host.name} preview`}
    >
      <div className="demo-pip-shell">
        <MockRemoteScreen platform={host.platform} name={host.name} active={active} cursor={active ? cursor : null} />

        <div className="demo-pip-scrim top" aria-hidden="true" />
        <div className="demo-pip-scrim bottom" aria-hidden="true" />

        <div className="demo-pip-top">
          <div className="demo-pip-identity">
            <span className="demo-pip-dot" />
            <span className="demo-pip-name">{host.name}</span>
            {!active && <span className="demo-pip-live">Live</span>}
          </div>
          {active ? (
            <span className="demo-pip-control-pill">
              <i />
              In control
            </span>
          ) : (
            <div className="demo-pip-actions">
              <button type="button" className="demo-pip-btn" onClick={() => stepWidth(-1)} aria-label="Make preview smaller" title="Smaller">
                <Minus size={15} strokeWidth={2.4} />
              </button>
              <button type="button" className="demo-pip-btn" onClick={() => stepWidth(1)} aria-label="Make preview larger" title="Larger">
                <Plus size={15} strokeWidth={2.4} />
              </button>
              <button
                type="button"
                className={joinClasses('demo-pip-btn', settings.pipPinned && 'is-on')}
                onClick={() => void bridge.setPipPinned(!settings.pipPinned)}
                aria-label={settings.pipPinned ? 'Unpin preview' : 'Keep preview open'}
                title={settings.pipPinned ? 'Hide when idle' : 'Keep preview open'}
              >
                {settings.pipPinned ? <Pin size={14} strokeWidth={2.2} /> : <PinOff size={14} strokeWidth={2.2} />}
              </button>
              <button
                type="button"
                className="demo-pip-btn close"
                onClick={() => void bridge.setPipPinned(false)}
                aria-label="Hide preview"
                title="Hide preview"
              >
                <X size={15} strokeWidth={2.4} />
              </button>
            </div>
          )}
        </div>

        <div className="demo-pip-bottom">
          {active ? (
            <>
              <span className="demo-pip-hint">
                <span className="demo-keys">
                  <kbd>{keys.ctrl}</kbd>
                  <kbd>{keys.alt}</kbd>
                  <kbd>Space</kbd>
                </span>
                <span className="demo-hint-label">Release</span>
              </span>
              <span className="demo-pip-hint right">
                <span className="demo-keys">
                  <kbd>{keys.ctrl}</kbd>
                  <kbd>{keys.alt}</kbd>
                  <kbd>+</kbd>
                  <span className="demo-key-sep">/</span>
                  <kbd>−</kbd>
                </span>
                <span className="demo-hint-label">Size</span>
              </span>
            </>
          ) : (
            <>
              <span className="demo-pip-idle-note">Preview stays in the corner while you work</span>
              <span
                className="demo-pip-grip"
                role="separator"
                aria-label="Drag to resize preview"
                title="Drag to resize"
                onPointerDown={startResize}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M11 4L4 11M11 8L8 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
