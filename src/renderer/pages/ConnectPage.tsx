import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Apple,
  ArrowRight,
  ChevronRight,
  CornerUpLeft,
  Info,
  KeyRound,
  LoaderCircle,
  Monitor,
  MousePointer2,
  Pin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unplug,
  Wifi,
  X,
} from 'lucide-react'
import { oppositeEdge, edgeLabel } from '@shared/keymap'
import type { DriftBridge } from '@shared/api'
import type { AppState, DiscoveredHost, OSPlatform } from '@shared/types'
import { EdgeCard } from '../components/EdgeCard'
import { PreviewCard } from '../components/PreviewCard'
import { MockRemoteScreen } from '../components/MockRemoteScreen'
import { capitalize, deviceNoun, joinClasses, keyCombo } from '../lib/ui'

interface Props {
  state: AppState
  bridge: DriftBridge
  modalOpen: boolean
  onConnectHost: (host: DiscoveredHost) => void
  onOpenManual: () => void
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void
}

export function ConnectPage({ state, bridge, modalOpen, onConnectHost, onOpenManual, onToast }: Props) {
  const { controller, settings } = state
  const link = controller.link
  const [rescanning, setRescanning] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const connected = link.status === 'live' && Boolean(link.host)
  const defaultOtherPlatform: OSPlatform = state.platform === 'darwin' ? 'win32' : 'darwin'
  const otherPlatform = link.host?.platform ?? controller.discovered[0]?.platform ?? defaultOtherPlatform
  const otherNoun = deviceNoun(otherPlatform)

  const pendingConnecting = (link.status === 'pairing' || link.status === 'connecting') && Boolean(link.host)
  const strayError =
    !connected &&
    !modalOpen &&
    (link.status === 'error' || link.status === 'closed') &&
    link.error &&
    link.errorCode !== 'not-paired'
      ? link.error
      : null

  // On a Mac used as the controller, the event tap needs Accessibility before
  // edge crossing and input capture can work. Windows hooks can also fail.
  const needsMacPermission = state.platform === 'darwin' && !state.permissions.accessibility
  const alertTitle = needsMacPermission
    ? 'Allow Drift to catch the edge on this Mac'
    : 'Edge crossing is not ready on this computer'
  const alertAction = needsMacPermission ? 'Allow input access' : 'Try again'
  const retryCapture = async (): Promise<void> => {
    try {
      if (needsMacPermission) {
        // Opens the macOS prompt. The permission poll starts capture as soon as
        // Accessibility is switched on, so do not start it a second time here.
        await bridge.requestPermission('accessibility')
        onToast('Allow Drift in Accessibility, then return here.', 'info')
      } else {
        await bridge.retryCapture()
        onToast('Trying input capture again.', 'info')
      }
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not check input access.', 'error')
    }
  }

  const rescan = async (): Promise<void> => {
    setRescanning(true)
    try {
      await bridge.rescan()
    } catch {
      // discovery keeps running
    }
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setRescanning(false), 1150)
  }

  return (
    <div className="page connect-page">
      <header className="page-head">
        <div className="page-head-copy">
          <span className="eyebrow">
            <span className="eyebrow-mark" />
            {connected ? 'Connected' : 'Connect'}
          </span>
          <h1>
            {connected ? (
              <>
                Your {otherNoun} is <em>within reach.</em>
              </>
            ) : (
              <>
                Bring your {otherNoun} <em>into reach.</em>
              </>
            )}
          </h1>
          <p>
            One keyboard and mouse. Two computers on the same Wi-Fi, with a live preview in the corner.
          </p>
        </div>
        <div className="head-badge" aria-hidden="true">
          <span className="head-badge-ring ring-1" />
          <span className="head-badge-ring ring-2" />
          <span className="head-badge-core">
            <Sparkles size={17} strokeWidth={1.9} />
          </span>
          <span className="head-badge-label">LAN only</span>
        </div>
      </header>

      {controller.captureError && (
        <div className="capture-alert" role="alert">
          <span className="capture-alert-icon" aria-hidden="true">
            <AlertTriangle size={17} strokeWidth={2.1} />
          </span>
          <div className="capture-alert-copy">
            <strong>{alertTitle}</strong>
            <span>{controller.captureError}</span>
          </div>
          <button type="button" className="btn-primary btn-sm" onClick={() => void retryCapture()}>
            {alertAction}
          </button>
        </div>
      )}

      <div className="connect-grid">
        <div className="connect-main">
          {connected && link.host ? (
            <ConnectedHero state={state} bridge={bridge} onToast={onToast} />
          ) : (
            <>
              <section className="card nearby-card">
                <div className="card-head">
                  <div>
                    <h2>Nearby screens</h2>
                    <p>Computers sharing on this Wi-Fi network.</p>
                  </div>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => void rescan()} disabled={rescanning}>
                    <RefreshCw size={14} strokeWidth={2.3} className={rescanning ? 'spin' : ''} />
                    {rescanning ? 'Scanning' : 'Rescan'}
                  </button>
                </div>

                <div className="radar-strip">
                  <div className={joinClasses('radar', rescanning && 'is-pinging')} aria-hidden="true">
                    <span className="radar-ring r1" />
                    <span className="radar-ring r2" />
                    <span className="radar-ring r3" />
                    <span className="radar-sweep" />
                    <span className="radar-core" />
                    <span className="radar-blip b1" />
                    <span className="radar-blip b2" />
                  </div>
                  <div className="radar-copy">
                    <strong>
                      {controller.discovered.length > 0
                        ? `${controller.discovered.length} ${controller.discovered.length === 1 ? 'screen' : 'screens'} in reach`
                        : `Looking for your ${otherNoun}…`}
                    </strong>
                    <span>
                      {controller.discovered.length > 0
                        ? 'Pick a computer to pair. You only need the code once.'
                        : `Open Drift on your ${otherNoun} and keep both computers on the same Wi-Fi.`}
                    </span>
                  </div>
                  <span className="scan-chip">
                    <span className="scan-chip-dot" />
                    Live
                  </span>
                </div>

                {pendingConnecting && !modalOpen && link.host && (
                  <div className="connecting-strip" role="status">
                    <LoaderCircle size={16} className="spin" />
                    <span>
                      Reaching <strong>{link.host.name}</strong>…
                    </span>
                    <button type="button" className="text-btn" onClick={() => void bridge.cancelConnect()}>
                      Cancel
                    </button>
                  </div>
                )}

                {strayError && (
                  <div className="inline-error" role="alert">
                    <AlertTriangle size={16} strokeWidth={2.1} />
                    <span>{strayError}</span>
                    <button type="button" className="inline-error-x" onClick={() => void bridge.cancelConnect()} aria-label="Dismiss">
                      <X size={14} />
                    </button>
                  </div>
                )}

                <div className="host-list">
                  {controller.discovered.map((host) => {
                    const isPending = pendingConnecting && link.host?.id === host.id && !modalOpen
                    return (
                      <div className={joinClasses('host-row', isPending && 'is-pending')} key={host.id}>
                        <HostBadge platform={host.platform} />
                        <div className="host-meta">
                          <div className="host-name-row">
                            <strong>{host.name}</strong>
                            {host.paired && (
                              <span className="paired-tag">
                                <ShieldCheck size={12} strokeWidth={2.3} />
                                Paired
                              </span>
                            )}
                          </div>
                          <span className="host-sub">
                            {host.platform === 'darwin' ? 'Mac' : host.platform === 'win32' ? 'Windows PC' : 'Computer'} · {host.address}
                          </span>
                        </div>
                        <div className="signal-bars" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                          <i />
                        </div>
                        <button
                          type="button"
                          className={joinClasses('btn-primary btn-sm host-connect', host.paired && 'is-paired')}
                          disabled={pendingConnecting || modalOpen}
                          onClick={() => onConnectHost(host)}
                        >
                          {isPending ? (
                            <>
                              <LoaderCircle size={14} className="spin" />
                              Connecting
                            </>
                          ) : host.paired ? (
                            <>
                              Connect
                              <ArrowRight size={15} strokeWidth={2.4} />
                            </>
                          ) : (
                            <>
                              <KeyRound size={14} strokeWidth={2.2} />
                              Pair &amp; connect
                            </>
                          )}
                        </button>
                      </div>
                    )
                  })}

                  {controller.discovered.length === 0 && (
                    <>
                      <div className="host-row host-skeleton" aria-hidden="true">
                        <span className="skel skel-badge" />
                        <div className="host-meta">
                          <span className="skel skel-line w-40" />
                          <span className="skel skel-line w-25" />
                        </div>
                        <span className="skel skel-btn" />
                      </div>
                      <div className="host-row host-skeleton second" aria-hidden="true">
                        <span className="skel skel-badge" />
                        <div className="host-meta">
                          <span className="skel skel-line w-30" />
                          <span className="skel skel-line w-20" />
                        </div>
                        <span className="skel skel-btn" />
                      </div>
                      <div className="host-empty-note">
                        <Wifi size={15} strokeWidth={2.1} />
                        <span>
                          Nothing yet. Most {otherNoun === 'Mac' ? 'Macs' : otherNoun === 'PC' ? 'PCs' : 'computers'} show up within a
                          couple of seconds.
                        </span>
                      </div>
                    </>
                  )}
                </div>

                <div className="nearby-foot">
                  <span className="nearby-tip">
                    <Info size={14} strokeWidth={2.1} />
                    First connection uses a 6-digit code. After that, this computer is remembered.
                  </span>
                  <button type="button" className="text-btn" onClick={onOpenManual}>
                    Connect with address
                    <ChevronRight size={14} strokeWidth={2.3} />
                  </button>
                </div>
              </section>

              <section className="steps-ribbon" aria-label="How pairing works">
                <div className="step">
                  <span className="step-num">01</span>
                  <div>
                    <strong>Open Drift on your {otherNoun}</strong>
                    <span>Choose Share to show its code.</span>
                  </div>
                </div>
                <ChevronRight size={15} className="step-chevron" />
                <div className="step">
                  <span className="step-num">02</span>
                  <div>
                    <strong>Pick it from this list</strong>
                    <span>No cables or dongles.</span>
                  </div>
                </div>
                <ChevronRight size={15} className="step-chevron" />
                <div className="step">
                  <span className="step-num">03</span>
                  <div>
                    <strong>Type the 6 digits</strong>
                    <span>Paired for good.</span>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>

        <aside className="connect-side">
          <PreviewCard state={state} bridge={bridge} />
          <EdgeCard
            edge={settings.edge}
            otherName={`your ${otherNoun}`}
            platform={state.platform}
            onChange={(edge) => void bridge.setEdge(edge)}
          />
        </aside>
      </div>
    </div>
  )
}

/* ------------------------------ Connected hero ----------------------------- */

function ConnectedHero({
  state,
  bridge,
  onToast,
}: {
  state: AppState
  bridge: DriftBridge
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void
}) {
  const { controller, settings } = state
  const link = controller.link
  const host = link.host
  if (!host) return null
  const controlling = controller.controlling
  const hostNoun = host.platform === 'darwin' ? 'Mac' : host.platform === 'win32' ? 'PC' : 'computer'
  const entryEdge = oppositeEdge(settings.edge)
  const keys = keyCombo(state.platform)
  const thisNoun = deviceNoun(state.platform)
  const thisLabel = state.platform === 'darwin' ? 'This Mac' : 'This PC'

  const togglePin = async (): Promise<void> => {
    await bridge.setPipPinned(!settings.pipPinned)
    onToast(settings.pipPinned ? 'Preview unpinned.' : 'Preview pinned bottom-right.', 'info')
  }

  return (
    <section className={joinClasses('hero-connected', controlling && 'is-controlling')}>
      <div className="hero-glow" aria-hidden="true" />
      <div className="hero-dots" aria-hidden="true" />

      <div className="hero-top">
        <div className="hero-top-left">
          <span className="hero-status-pill">
            <span className="hero-status-dot" />
            {controlling ? 'In control' : 'Connected over Wi-Fi'}
          </span>
          <span className="hero-secure">
            <ShieldCheck size={13} strokeWidth={2.1} />
            Encrypted &amp; direct
          </span>
        </div>
        <button
          type="button"
          className="hero-icon-btn"
          aria-label="Disconnect from this computer"
          title="Disconnect"
          onClick={() => void bridge.disconnectController()}
        >
          <Unplug size={16} strokeWidth={2.1} />
        </button>
      </div>

      <div className="hero-body">
        <div className="hero-copy">
          <div className="hero-device">
            <span className={joinClasses('hero-os', host.platform === 'darwin' ? 'is-mac' : 'is-win')}>
              {host.platform === 'darwin' ? <Apple size={21} strokeWidth={1.9} /> : <Monitor size={20} strokeWidth={1.9} />}
            </span>
            <div className="hero-device-text">
              <span className="hero-overline">{controlling ? 'Keyboard + mouse on' : 'Ready when you are'}</span>
              <h2>{host.name}</h2>
              <p>
                {hostNoun} · {link.address}:{link.port}
              </p>
            </div>
          </div>

          <p className="hero-lead">
            {controlling ? (
              <>
                You’re on <strong>{host.name}</strong>. Push into its <strong>{edgeLabel(entryEdge)}</strong>, or press{' '}
                <span className="inline-keys">
                  <kbd>{keys.ctrl}</kbd>
                  <kbd>{keys.alt}</kbd>
                  <kbd>Space</kbd>
                </span>{' '}
                to come back.
              </>
            ) : (
              <>
                Move your pointer past the <strong>{settings.edge} edge</strong> of this screen. The preview opens bottom-right and your
                keyboard follows you onto the {hostNoun}.
              </>
            )}
          </p>

          <div className="hero-cta">
            {controlling ? (
              <button type="button" className="btn-accent" onClick={() => void bridge.returnToPc()}>
                <CornerUpLeft size={16} strokeWidth={2.3} />
                Return to this {thisNoun === 'Mac' ? 'Mac' : 'PC'}
                <span className="btn-inline-keys">
                  <kbd>{keys.ctrl}</kbd>
                  <kbd>{keys.alt}</kbd>
                  <kbd>Space</kbd>
                </span>
              </button>
            ) : (
              <button type="button" className="btn-accent" onClick={() => void bridge.takeControl()} disabled={!link.mediaLive}>
                <MousePointer2 size={16} strokeWidth={2.2} />
                Take control now
                <ArrowRight size={16} strokeWidth={2.4} />
              </button>
            )}
            <button type="button" className="btn-dark-ghost" onClick={() => void togglePin()}>
              <Pin size={15} strokeWidth={2.1} />
              {settings.pipPinned ? 'Preview pinned' : 'Preview screen'}
            </button>
          </div>
        </div>

        <div className="hero-diagram" aria-hidden="true">
          <div className="hd-orbit a" />
          <div className="hd-orbit b" />
          <div className="hd-monitor hd-pc">
            <div className="hd-screen">
              <span className="hd-bar" />
              <span className="hd-bar short" />
              <div className="hd-blocks">
                <i />
                <i />
                <i />
              </div>
            </div>
            <div className="hd-neck" />
            <div className="hd-foot" />
            <span className="hd-label">{thisLabel}</span>
          </div>
          <div className={joinClasses('hd-bridge', controlling && 'is-on')}>
            <span className="hd-line" />
            <span className="hd-dot" />
            <ArrowRight size={13} strokeWidth={2.4} />
          </div>
          <div className={joinClasses('hd-monitor hd-target', controlling && 'is-active')}>
            <div className="hd-target-screen">
              <MockRemoteScreen platform={host.platform} name={host.name} active={controlling} cursor={controlling ? { x: 46, y: 58 } : null} />
            </div>
            <div className="hd-neck" />
            <div className="hd-foot" />
            <span className="hd-label">{host.name}</span>
          </div>
        </div>
      </div>

      <div className="hero-foot">
        <div className="hero-fact">
          <span>Switch edge</span>
          <strong>
            {capitalize(settings.edge)}
          </strong>
        </div>
        <div className="hero-fact">
          <span>Preview</span>
          <strong>
            {settings.pipWidth} px · bottom right
          </strong>
        </div>
        <div className="hero-fact">
          <span>Signal</span>
          <strong>{link.mediaLive ? 'Direct on Wi-Fi' : 'Finishing link…'}</strong>
        </div>
      </div>
    </section>
  )
}

function HostBadge({ platform }: { platform: OSPlatform }) {
  return (
    <span className={joinClasses('host-badge', platform === 'darwin' ? 'is-mac' : 'is-win')}>
      {platform === 'darwin' ? <Apple size={21} strokeWidth={1.9} /> : <Monitor size={20} strokeWidth={1.9} />}
    </span>
  )
}
