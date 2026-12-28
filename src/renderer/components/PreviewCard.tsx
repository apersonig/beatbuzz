import { MousePointer2, Pin, PictureInPicture2 } from 'lucide-react'
import type { DriftBridge } from '@shared/api'
import {
  PIP_MAX_WIDTH,
  PIP_MIN_WIDTH,
  type AppState,
  type OSPlatform,
} from '@shared/types'
import { deviceNoun, joinClasses, keyCombo } from '../lib/ui'
import { MockRemoteScreen } from './MockRemoteScreen'

interface Props {
  state: AppState
  bridge: DriftBridge
  wide?: boolean
}

const PRESETS: Array<{ label: string; width: number }> = [
  { label: 'Compact', width: 320 },
  { label: 'Balanced', width: 430 },
  { label: 'Wide', width: 620 },
]

export function PreviewCard({ state, bridge, wide = false }: Props) {
  const { settings, controller } = state
  const link = controller.link
  const width = settings.pipWidth
  const pinned = settings.pipPinned
  const connected = controller.link.status === 'live' && controller.link.host
  const remotePlatform: OSPlatform = connected && link.host ? link.host.platform : state.platform === 'darwin' ? 'win32' : 'darwin'
  const remoteName = (connected && link.host?.name) || (remotePlatform === 'darwin' ? 'Studio Mac' : 'Studio PC')
  const otherNoun = deviceNoun(remotePlatform)
  // Visual scale: a 1000 px preview fills most of the mock desk.
  const pipFraction = Math.max(0.31, Math.min(0.78, width / 1000))
  const keys = keyCombo(state.platform)

  const commitWidth = (value: number): void => {
    void bridge.setPipWidth(value, true)
  }

  return (
    <section className={joinClasses('card preview-card', wide && 'is-wide')}>
      <div className="card-head">
        <div>
          <h2>Preview window</h2>
          <p>Pops up in the bottom-right when you reach your {otherNoun}.</p>
        </div>
        <span className="card-chip">
          <PictureInPicture2 size={14} strokeWidth={2.1} />
          Bottom right
        </span>
      </div>

      <div className="preview-body">
        <div className="preview-stage-wrap">
          <div className={joinClasses('preview-desk', controller.controlling && 'is-active')}>
            <div className="desk-glow desk-glow-a" />
            <div className="desk-glow desk-glow-b" />
            <div className="desk-topbar">
              <span className="desk-pill" />
              <span className="desk-pill short" />
              <span className="desk-pill tiny" />
            </div>
            <div className="desk-window">
              <div className="desk-window-bar">
                <i />
                <i />
                <i />
                <span />
              </div>
              <div className="desk-window-body">
                <span className="dw-line w-70" />
                <span className="dw-line w-45" />
                <div className="dw-blocks">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            </div>
            <div className="desk-taskbar">
              <span className="desk-taskbar-start" />
              <span className="desk-taskbar-dot" />
              <span className="desk-taskbar-dot" />
              <span className="desk-taskbar-spacer" />
              <span className="desk-taskbar-clock" />
            </div>
            <div className="desk-pip" style={{ width: `${pipFraction * 100}%` }}>
              <MockRemoteScreen
                platform={remotePlatform}
                name={remoteName}
                active={controller.controlling}
                cursor={controller.controlling ? { x: 58, y: 58 } : null}
              />
              <span className="desk-pip-border" />
              <span className="desk-pip-badge">{controller.controlling ? 'In control' : 'Live preview'}</span>
            </div>
          </div>
        </div>

        <div className="preview-controls">
          <div className="size-row">
            <div className="size-row-head">
              <label htmlFor="pip-size">Preview size</label>
              <span className="size-value">
                {width}
                <small>px</small>
              </span>
            </div>
            <div className="size-slider-row">
              <span className="size-cap">S</span>
              <input
                id="pip-size"
                className="range"
                type="range"
                min={PIP_MIN_WIDTH}
                max={PIP_MAX_WIDTH}
                step={10}
                value={width}
                aria-label="Preview window width"
                style={{ ['--range-progress' as string]: `${((width - PIP_MIN_WIDTH) / (PIP_MAX_WIDTH - PIP_MIN_WIDTH)) * 100}%` }}
                onChange={(event) => void bridge.setPipWidth(Number(event.target.value), false)}
                onPointerUp={() => void bridge.setPipWidth(width, true)}
                onKeyUp={() => void bridge.setPipWidth(width, true)}
                onTouchEnd={() => void bridge.setPipWidth(width, true)}
              />
              <span className="size-cap">L</span>
            </div>
          </div>

          <div className="preset-row" role="group" aria-label="Preview size presets">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className={joinClasses('preset-btn', Math.abs(width - preset.width) <= 8 && 'is-active')}
                onClick={() => commitWidth(preset.width)}
              >
                <span>{preset.label}</span>
                <small>{preset.width}</small>
              </button>
            ))}
          </div>

          <div className="pin-row">
            <div className="pin-copy">
              <span className="pin-title">
                <Pin size={14} strokeWidth={2.2} />
                Keep preview open
              </span>
              <span className="pin-sub">Stay pinned after you return to this {deviceNoun(state.platform)}.</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pinned}
              aria-label="Keep preview open when idle"
              className={joinClasses('switch', pinned && 'is-on')}
              onClick={() => void bridge.setPipPinned(!pinned)}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <p className="micro-hint">
            <MousePointer2 size={12} strokeWidth={2.2} />
            <span>
              Drag the preview corner, or press{' '}
              <kbd>{keys.ctrl}</kbd>
              <kbd>{keys.alt}</kbd>
              <kbd>+</kbd>
              <span className="hint-sep">/</span>
              <kbd>−</kbd> while in control.
            </span>
          </p>
        </div>
      </div>
    </section>
  )
}
