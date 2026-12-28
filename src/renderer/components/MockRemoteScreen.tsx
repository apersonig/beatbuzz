import { Apple, BatteryMedium, Search, Wifi } from 'lucide-react'
import type { OSPlatform } from '@shared/types'

export interface MockCursor {
  x: number
  y: number
}

interface Props {
  platform: OSPlatform
  name?: string
  active?: boolean
  cursor?: MockCursor | null
}

/**
 * A crisp CSS-only desktop used in the browser demo and in the small PiP
 * illustration on the Connect page. The real desktop app uses live WebRTC video.
 */
export function MockRemoteScreen({ platform, name, active = false, cursor = null }: Props) {
  if (platform === 'win32') {
    return (
      <div className="mock-screen mock-win" aria-hidden="true">
        <div className="mw-bg mw-bg-a" />
        <div className="mw-bg mw-bg-b" />
        <div className="mw-window">
          <div className="mw-titlebar">
            <span className="mw-win-dots">
              <i />
              <i />
              <i />
            </span>
            <span className="mw-title">{name || 'Studio PC'} — Explorer</span>
          </div>
          <div className="mw-body">
            <div className="mw-side">
              <span />
              <span />
              <span className="short" />
              <span />
            </div>
            <div className="mw-content">
              <div className="mw-row">
                <i className="mw-file folder" />
                <div>
                  <b />
                  <em />
                </div>
              </div>
              <div className="mw-row">
                <i className="mw-file blue" />
                <div>
                  <b />
                  <em />
                </div>
              </div>
              <div className="mw-row">
                <i className="mw-file amber" />
                <div>
                  <b />
                  <em />
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="mw-taskbar">
          <span className="mw-start">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="mw-search" />
          <span className="mw-tray">
            <Wifi />
            <span>9:41</span>
          </span>
        </div>
        {cursor && active && (
          <span className="mock-cursor" style={{ left: `${cursor.x}%`, top: `${cursor.y}%` }}>
            <svg viewBox="0 0 24 24" width="100%" height="100%">
              <path d="M5 2.8 19.5 12l-6.2 1.2-2.6 6.2L5 2.8Z" fill="#fff" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="mock-screen mock-mac" aria-hidden="true">
      <div className="mm-bg mm-bg-a" />
      <div className="mm-bg mm-bg-b" />
      <div className="mm-bg mm-bg-c" />
      <div className="mm-menubar">
        <div className="mm-menu-left">
          <span className="mm-apple">
            <Apple />
          </span>
          <strong>{name || 'Studio Mac'}</strong>
          <span className="mm-menu-item">File</span>
          <span className="mm-menu-item">Edit</span>
          <span className="mm-menu-item">View</span>
        </div>
        <div className="mm-menu-right">
          <Wifi />
          <BatteryMedium />
          <Search />
          <span>9:41</span>
        </div>
      </div>

      <div className="mm-window mm-window-main">
        <div className="mm-window-bar">
          <span className="mm-lights">
            <i />
            <i />
            <i />
          </span>
          <span className="mm-window-title">Studio notes</span>
          <span className="mm-window-tools">
            <i />
            <i />
          </span>
        </div>
        <div className="mm-window-body">
          <div className="mm-sidebar">
            <span className="mm-side-head" />
            <span className="mm-side-row is-active">
              <i />
              <b />
            </span>
            <span className="mm-side-row">
              <i />
              <b />
            </span>
            <span className="mm-side-row">
              <i />
              <b className="short" />
            </span>
            <span className="mm-side-sep" />
            <span className="mm-side-row">
              <i />
              <b />
            </span>
            <span className="mm-side-row">
              <i />
              <b className="short" />
            </span>
          </div>
          <div className="mm-doc">
            <span className="mm-kicker">Today</span>
            <span className="mm-heading" />
            <span className="mm-line" />
            <span className="mm-line w-90" />
            <span className="mm-line w-75" />
            <div className="mm-card-row">
              <div className="mm-note-card">
                <span className="mm-card-dot lime" />
                <b />
                <em />
              </div>
              <div className="mm-note-card">
                <span className="mm-card-dot orange" />
                <b />
                <em />
              </div>
            </div>
            <span className="mm-line w-85" />
            <span className="mm-line w-60" />
          </div>
        </div>
      </div>

      <div className="mm-widget">
        <span className="mm-widget-day">WED</span>
        <strong>16</strong>
        <span className="mm-widget-line" />
        <span className="mm-widget-line short" />
      </div>

      <div className="mm-dock">
        <span className="mm-dock-icon blue" />
        <span className="mm-dock-icon sky" />
        <span className="mm-dock-icon amber" />
        <span className="mm-dock-icon mint" />
        <span className="mm-dock-sep" />
        <span className="mm-dock-icon coral" />
        <span className="mm-dock-icon paper" />
      </div>

      {cursor && active && (
        <span className="mock-cursor" style={{ left: `${cursor.x}%`, top: `${cursor.y}%` }}>
          <svg viewBox="0 0 24 24" width="100%" height="100%">
            <path d="M5 2.8 19.5 12l-6.2 1.2-2.6 6.2L5 2.8Z" fill="#fff" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        </span>
      )}
    </div>
  )
}
