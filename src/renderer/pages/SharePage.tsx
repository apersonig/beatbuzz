import { useState } from 'react'
import { AlertTriangle, Apple, Copy, KeyRound, Monitor, Power, RefreshCw } from 'lucide-react'
import type { DriftBridge } from '@shared/api'
import type { AppState, PermissionKind } from '@shared/types'
import { CaptureAlert } from '../components/CaptureAlert'
import { joinClasses, MAC_PERMISSION_HINT, MAC_RESTART_HINT, shortCode } from '../lib/ui'

interface Props {
  state: AppState
  bridge: DriftBridge
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void
}

export function SharePage({ state, bridge, onToast }: Props) {
  const { host, permissions, platform } = state
  const [toggling, setToggling] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [requested, setRequested] = useState<PermissionKind[]>([])
  const isMac = platform === 'darwin'
  const noun = isMac ? 'Mac' : platform === 'win32' ? 'PC' : 'computer'
  const address = host.addresses[0] ?? state.network.addresses[0] ?? 'No Wi-Fi address'
  const running = host.running && host.enabled
  const code = host.code.padEnd(6, '•').slice(0, 6).split('')
  const active = host.activeController
  const screenOk = permissions.screen === 'granted'
  const accessOk = permissions.accessibility
  // Once every missing permission was requested, macOS needs Drift to restart
  // before the grants take effect, so make Restart Drift the main action.
  const missingPermissions: PermissionKind[] = []
  if (!screenOk) missingPermissions.push('screen')
  if (!accessOk) missingPermissions.push('accessibility')
  const waitingForRestart = missingPermissions.length > 0 && missingPermissions.every((kind) => requested.includes(kind))

  const toggleSharing = async (): Promise<void> => {
    setToggling(true)
    try {
      await bridge.setHostEnabled(!host.enabled)
      onToast(!host.enabled ? 'Sharing is on. This computer is visible on Wi-Fi.' : 'Sharing is off.', 'info')
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not change sharing.', 'error')
    } finally {
      setToggling(false)
    }
  }

  const copy = async (text: string, label: string): Promise<void> => {
    try {
      await bridge.copyText(text)
      onToast(label, 'success')
    } catch {
      onToast('Could not copy. Select and copy it manually.', 'error')
    }
  }

  const regenerate = async (): Promise<void> => {
    setBusyAction('code')
    try {
      await bridge.regenerateCode()
      onToast('New pairing code ready. Old unpaired codes no longer work.', 'success')
    } finally {
      setBusyAction(null)
    }
  }

  const request = async (kind: PermissionKind): Promise<void> => {
    setBusyAction(kind)
    try {
      await bridge.requestPermission(kind)
      setRequested((prev) => (prev.includes(kind) ? prev : [...prev, kind]))
      onToast(
        kind === 'screen'
          ? 'Allow Drift in Screen Recording, then restart Drift to apply it.'
          : 'Allow Drift in Accessibility. If Drift still asks, restart Drift.',
        'info',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const restartDrift = async (): Promise<void> => {
    try {
      await bridge.restartApp()
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not restart Drift.', 'error')
    }
  }

  return (
    <div className="page share-page">
      <header className="page-head">
        <div className="page-head-copy">
          <h1>Let your {noun} be controlled.</h1>
        </div>
      </header>

      {isMac && !(screenOk && accessOk) && (
        <CaptureAlert
          title="Allow Drift to share this Mac"
          message={
            !screenOk && !accessOk
              ? 'Allow Screen Recording to send this screen, and Accessibility so the other computer can control it.'
              : !screenOk
                ? 'Allow Screen Recording to send this screen to the live preview.'
                : 'Allow Accessibility so the other computer can move the pointer and type here.'
          }
          hint={waitingForRestart ? MAC_RESTART_HINT : MAC_PERMISSION_HINT}
          actions={[
            ...(screenOk
              ? []
              : [
                  {
                    label: busyAction === 'screen' ? 'Opening…' : 'Open Settings',
                    ariaLabel: 'Open Screen Recording settings',
                    disabled: busyAction === 'screen',
                    quiet: waitingForRestart,
                    onClick: () => void request('screen'),
                  },
                ]),
            ...(accessOk
              ? []
              : [
                  {
                    label: busyAction === 'accessibility' ? 'Asking…' : 'Allow',
                    ariaLabel: 'Allow Accessibility',
                    disabled: busyAction === 'accessibility',
                    quiet: waitingForRestart,
                    onClick: () => void request('accessibility'),
                  },
                ]),
            { label: 'Restart Drift', quiet: !waitingForRestart, onClick: () => void restartDrift() },
          ]}
        />
      )}

      <section className="card share-card">
        <div className="share-top">
          <div className="share-toggle-wrap">
            <span>{host.enabled ? 'Sharing on' : 'Sharing off'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={host.enabled}
              aria-label="Share this device on Wi-Fi"
              className={joinClasses('switch switch-lg', host.enabled && 'is-on')}
              disabled={toggling}
              onClick={() => void toggleSharing()}
            >
              <span className="switch-knob" />
            </button>
          </div>
        </div>

        {host.error && (
          <div className="inline-error" role="alert">
            <AlertTriangle size={16} strokeWidth={2.1} />
            <span>{host.error}</span>
          </div>
        )}

        {host.capture.error && (
          <div className="inline-error" role="alert">
            <AlertTriangle size={16} strokeWidth={2.1} />
            <span>{host.capture.error}</span>
          </div>
        )}

        {active && (
          <div className="active-session" role="status">
            <div className="active-session-left">
              <span className="active-session-pulse" />
              <div>
                <strong>{active.name} is connected</strong>
                <span>{active.controlling ? `In control of this ${noun} right now` : 'Screen link open — waiting for input'}</span>
              </div>
            </div>
            <button type="button" className="btn-danger-ghost btn-sm" onClick={() => void bridge.disconnectHost()}>
              <Power size={14} strokeWidth={2.2} />
              End session
            </button>
          </div>
        )}

        <div className={joinClasses('pair-panel', !running && 'is-paused')}>
          <div className="pair-panel-copy">
            <span className="pair-panel-label">
              <KeyRound size={14} strokeWidth={2.2} />
              Pairing code
            </span>
            <p>
              {running
                ? 'Type these 6 digits on your other computer the first time you connect.'
                : 'Turn sharing on to reveal a code your other computer can use.'}
            </p>
            <div className="pair-code" aria-label={`Pairing code ${shortCode(host.code)}`}>
              {code.map((digit, index) => (
                <span key={index} className={joinClasses('pair-digit', index === 2 && 'group-end', !running && 'is-hidden')}>
                  {running ? digit : '•'}
                </span>
              ))}
            </div>
            <div className="pair-panel-actions">
              <button
                type="button"
                className="btn-panel"
                onClick={() => void copy(host.code, 'Pairing code copied.')}
                disabled={!running}
              >
                <Copy size={14} strokeWidth={2.2} />
                Copy code
              </button>
              <button
                type="button"
                className="btn-panel"
                onClick={() => void regenerate()}
                disabled={!running || busyAction === 'code'}
              >
                <RefreshCw size={14} strokeWidth={2.2} className={busyAction === 'code' ? 'spin' : ''} />
                New code
              </button>
            </div>
          </div>

          <div className="pair-panel-art" aria-hidden="true">
            <div className={joinClasses('share-radar', running && 'is-on')}>
              <span className="share-radar-ring r1" />
              <span className="share-radar-ring r2" />
              <span className="share-radar-ring r3" />
              <span className="share-radar-sweep" />
              <span className="share-radar-core">
                {isMac ? <Apple size={18} strokeWidth={1.9} /> : <Monitor size={17} strokeWidth={1.9} />}
              </span>
            </div>
            <span>{running ? 'Listening for your other computer' : 'Not broadcasting right now'}</span>
          </div>
        </div>

        <div className="share-meta-row">
          <div className="share-meta-item">
            <span>Wi-Fi address</span>
            <strong>{address}</strong>
          </div>
          <div className="share-meta-item">
            <span>Port</span>
            <strong>{host.port}</strong>
          </div>
          <button
            type="button"
            className="text-btn share-copy-addr"
            onClick={() => void copy(`${address}:${host.port}`, 'Address copied.')}
            disabled={!host.addresses.length}
          >
            <Copy size={13} strokeWidth={2.2} />
            Copy
          </button>
        </div>
      </section>
    </div>
  )
}
