import { useState } from 'react'
import {
  Accessibility,
  AlertCircle,
  AlertTriangle,
  Apple,
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  LoaderCircle,
  Monitor,
  MonitorUp,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { DriftBridge } from '@shared/api'
import type { AppState, PairedController, PermissionKind } from '@shared/types'
import { capitalize, formatPairedDate, joinClasses, shortCode } from '../lib/ui'

interface Props {
  state: AppState
  bridge: DriftBridge
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void
}

export function SharePage({ state, bridge, onToast }: Props) {
  const { host, permissions, platform, device } = state
  const [toggling, setToggling] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const isMac = platform === 'darwin'
  const isWindows = platform === 'win32'
  const noun = isMac ? 'Mac' : isWindows ? 'PC' : 'computer'
  const address = host.addresses[0] ?? state.network.addresses[0] ?? 'No Wi-Fi address'
  const running = host.running && host.enabled
  const code = host.code.padEnd(6, '•').slice(0, 6).split('')
  const active = host.activeController
  const screenOk = permissions.screen === 'granted'
  const accessOk = permissions.accessibility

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
      onToast(
        kind === 'screen'
          ? 'Allow Drift in Screen Recording, then return here.'
          : 'Allow Drift in Accessibility, then return here.',
        'info',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const revoke = async (controller: PairedController): Promise<void> => {
    setBusyAction(controller.id)
    try {
      await bridge.revokeController(controller.id)
      onToast(`${controller.name} was removed. It needs the code to connect again.`, 'info')
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div className="page share-page">
      <header className="page-head">
        <div className="page-head-copy">
          <span className="eyebrow">
            <span className="eyebrow-mark" />
            {isMac ? 'Share this Mac' : 'Share this PC'}
          </span>
          <h1>
            Let your {noun} be <em>controlled.</em>
          </h1>
          <p>Open Drift on your other computer, choose this screen, and pair once. Your Wi-Fi does the rest.</p>
        </div>
        <span className={joinClasses('head-status', running ? 'is-on' : 'is-off')}>
          <span className="head-status-dot" />
          {running ? 'Visible on Wi-Fi' : 'Sharing paused'}
        </span>
      </header>

      <div className="share-grid">
        <div className="share-main">
          <section className="card share-card">
            <div className="share-top">
              <div className="share-availability">
                <span className={joinClasses('share-orb', running && 'is-on')}>
                  {running ? <Wifi size={19} strokeWidth={2.1} /> : <WifiOff size={19} strokeWidth={2.1} />}
                </span>
                <div className="share-avail-copy">
                  <span className="overline">{running ? 'Available on Wi-Fi' : 'Sharing is paused'}</span>
                  <h2>{running ? `${device.name} is ready` : `${device.name} is hidden`}</h2>
                  <p>
                    {running ? (
                      <>
                        Listening at <strong>{address}</strong> on port <strong>{host.port}</strong>
                      </>
                    ) : (
                      'Turn sharing on to let a paired computer see and control this screen.'
                    )}
                  </p>
                </div>
              </div>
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
              <div className="share-meta-item">
                <span>Network</span>
                <strong>{running ? 'Visible on this Wi-Fi' : 'Paused'}</strong>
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

          <section className="card share-steps-card">
            <div className="card-head">
              <div>
                <h2>Connect your other computer</h2>
                <p>Three short steps, once.</p>
              </div>
            </div>
            <div className="share-steps">
              <div className="share-step">
                <span className="step-num">01</span>
                <div>
                  <strong>Open Drift on the other computer</strong>
                  <span>Choose Connect in the sidebar.</span>
                </div>
                <ArrowRight size={14} />
              </div>
              <div className="share-step">
                <span className="step-num">02</span>
                <div>
                  <strong>Pick {device.name}</strong>
                  <span>It appears under Nearby screens.</span>
                </div>
                <ArrowRight size={14} />
              </div>
              <div className="share-step">
                <span className="step-num">03</span>
                <div>
                  <strong>Type the code above</strong>
                  <span>Paired for future sessions.</span>
                </div>
                <Check size={15} />
              </div>
            </div>
          </section>
        </div>

        <aside className="share-side">
          <section className="card perms-card">
            <div className="card-head">
              <div>
                <h2>{isMac ? 'macOS permissions' : 'Before you start'}</h2>
                <p>
                  {isMac
                    ? 'Two macOS permissions let Drift share this screen and accept input.'
                    : isWindows
                      ? 'This PC has everything it needs to share.'
                      : 'Remote control is available on Windows and macOS.'}
                </p>
              </div>
              <span className={joinClasses('card-chip', isMac && screenOk && accessOk ? 'is-ok' : '')}>
                <ShieldCheck size={14} strokeWidth={2.1} />
                {isMac ? (screenOk && accessOk ? 'All set' : 'Action needed') : 'Ready'}
              </span>
            </div>

            <div className="perm-list">
              <PermRow
                icon={<MonitorUp size={18} strokeWidth={2} />}
                title="Screen Recording"
                description={`Sends this ${noun}’s screen to the live preview on the other computer.`}
                ok={isMac ? screenOk : true}
                okText={isMac ? 'Granted' : 'Ready'}
                action={
                  isMac && !screenOk
                    ? {
                        label: busyAction === 'screen' ? 'Opening…' : 'Open Settings',
                        busy: busyAction === 'screen',
                        onClick: () => void request('screen'),
                      }
                    : undefined
                }
              />
              <PermRow
                icon={<Accessibility size={18} strokeWidth={2} />}
                title="Accessibility"
                description="Lets the paired computer move the pointer and type on this machine."
                ok={isMac ? accessOk : true}
                okText={isMac ? 'Granted' : 'Ready'}
                action={
                  isMac && !accessOk
                    ? {
                        label: busyAction === 'accessibility' ? 'Asking…' : 'Allow',
                        busy: busyAction === 'accessibility',
                        onClick: () => void request('accessibility'),
                      }
                    : undefined
                }
              />
              <PermRow
                icon={<Wifi size={18} strokeWidth={2} />}
                title="Local Wi-Fi"
                description={
                  address === 'No Wi-Fi address'
                    ? 'Connect this computer to Wi-Fi so the other one can find it.'
                    : `Sharing at ${address}. Video and input go directly between your computers — never through a cloud.`
                }
                ok={address !== 'No Wi-Fi address'}
                okText={address !== 'No Wi-Fi address' ? 'On Wi-Fi' : 'Offline'}
              />
            </div>

            {isMac && !(screenOk && accessOk) && (
              <div className="perm-note">
                <AlertCircle size={14} strokeWidth={2.1} />
                <span>After changing a permission in System Settings, reconnect from the other computer.</span>
              </div>
            )}
          </section>

          <section className="card paired-card">
            <div className="card-head">
              <div>
                <h2>Paired computers</h2>
                <p>These can reconnect without the code.</p>
              </div>
              <span className="count-chip">{host.controllers.length}</span>
            </div>

            {host.controllers.length === 0 ? (
              <div className="paired-empty">
                <span className="paired-empty-icon">
                  <ShieldCheck size={19} strokeWidth={1.9} />
                </span>
                <div>
                  <strong>No computers paired yet</strong>
                  <span>When your other computer types the code, it will appear here.</span>
                </div>
              </div>
            ) : (
              <div className="paired-list">
                {host.controllers.map((controller) => (
                  <div className="paired-row" key={controller.id}>
                    <span className={joinClasses('host-badge small', controller.platform === 'darwin' ? 'is-mac' : 'is-win')}>
                      {controller.platform === 'darwin' ? <Apple size={16} strokeWidth={1.9} /> : <Monitor size={16} strokeWidth={1.9} />}
                    </span>
                    <div className="paired-meta">
                      <strong>
                        {controller.name}
                        {active?.id === controller.id && <span className="online-tag">Connected</span>}
                      </strong>
                      <span>
                        {controller.platform === 'darwin' ? 'Mac' : controller.platform === 'win32' ? 'Windows PC' : 'Computer'} · paired{' '}
                        {formatPairedDate(controller.pairedAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="paired-remove"
                      aria-label={`Remove ${controller.name}`}
                      title="Remove this computer"
                      disabled={busyAction === controller.id}
                      onClick={() => void revoke(controller)}
                    >
                      {busyAction === controller.id ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} strokeWidth={2} />}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="paired-foot">Removing a computer ends its session and asks for the code next time.</div>
          </section>
        </aside>
      </div>
    </div>
  )
}

function PermRow({
  icon,
  title,
  description,
  ok,
  okText,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  ok: boolean
  okText: string
  action?: { label: string; busy: boolean; onClick: () => void }
}) {
  return (
    <div className={joinClasses('perm-row', ok ? 'is-ok' : 'is-warn')}>
      <span className="perm-icon">{icon}</span>
      <div className="perm-copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </div>
      {action ? (
        <button type="button" className="btn-primary btn-xs perm-action" onClick={action.onClick} disabled={action.busy}>
          {action.busy && <LoaderCircle size={12} className="spin" />}
          {action.label}
        </button>
      ) : (
        <span className={joinClasses('perm-pill', ok ? 'is-ok' : 'is-warn')}>
          {ok ? <Check size={12} strokeWidth={2.6} /> : <AlertCircle size={12} strokeWidth={2.4} />}
          {capitalize(okText)}
        </span>
      )}
    </div>
  )
}
