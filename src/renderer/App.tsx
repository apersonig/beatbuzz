import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Apple,
  Check,
  ChevronRight,
  Info,
  Monitor,
  MonitorSmartphone,
  RadioTower,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react'
import type { DriftBridge } from '@shared/api'
import type { AppState, DiscoveredHost, OSPlatform, Role } from '@shared/types'
import { getBridge } from './lib/bridge'
import type { DemoBridge } from './lib/demoBridge'
import { HostCaptureSession } from './lib/hostCapture'
import { joinClasses, type PairTarget } from './lib/ui'
import { ConnectPage } from './pages/ConnectPage'
import { SharePage } from './pages/SharePage'
import { SettingsPage } from './pages/SettingsPage'
import { DemoPip } from './components/DemoPip'
import { ManualModal, PairModal } from './components/Modals'

type View = 'connect' | 'share' | 'settings'
type ToastTone = 'info' | 'error' | 'success'

interface ToastState {
  id: number
  message: string
  tone: ToastTone
}

function viewForRole(role: Role): View {
  return role === 'host' ? 'share' : 'connect'
}

export function App() {
  const bridge = useMemo<DriftBridge>(() => getBridge(), [])
  const [state, setState] = useState<AppState | null>(null)
  const [bootError, setBootError] = useState<string | null>(null)
  const [view, setView] = useState<View>('connect')
  const [toast, setToast] = useState<ToastState | null>(null)
  const [pairTarget, setPairTarget] = useState<PairTarget | null>(null)
  const [pairCode, setPairCode] = useState('')
  const [pairError, setPairError] = useState<string | null>(null)
  const [manualOpen, setManualOpen] = useState(false)

  const toastTimer = useRef<number | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const lastRoleRef = useRef<Role | null>(null)
  const lastLinkStatusRef = useRef<string>('idle')

  const showToast = useCallback((message: string, tone: ToastTone = 'info') => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    setToast({ id: Date.now(), message, tone })
    toastTimer.current = window.setTimeout(() => setToast(null), 4200)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    }
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.platform = state?.platform ?? bridge.platform
    root.dataset.electron = String(bridge.isElectron)
    root.dataset.demo = String(bridge.isDemo)
  }, [bridge, state?.platform])

  useEffect(() => {
    let alive = true
    bridge
      .getBootstrap()
      .then((initial) => {
        if (!alive) return
        lastRoleRef.current = initial.settings.role
        lastLinkStatusRef.current = initial.controller.link.status
        setState(initial)
        setView(viewForRole(initial.settings.role))
      })
      .catch((error) => {
        if (!alive) return
        setBootError(error instanceof Error ? error.message : 'Drift could not start.')
      })
    const unsub = bridge.onState((next) => {
      if (!alive) return
      setState(next)
    })
    return () => {
      alive = false
      unsub()
    }
  }, [bridge])

  // Each page starts at its top after navigation.
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 })
  }, [view])

  // Follow role changes that did not come from a sidebar click (for example,
  // switching the demo platform). Settings stays open across role changes.
  useEffect(() => {
    if (!state) return
    const role = state.settings.role
    if (lastRoleRef.current !== null && lastRoleRef.current !== role) {
      if (view !== 'settings') setView(viewForRole(role))
    }
    lastRoleRef.current = role
  }, [state, view])

  // Keep the Mac's capture/answer session alive while this device is sharing.
  const isHostRole = state?.settings.role === 'host'
  useEffect(() => {
    if (!bridge.isElectron || !isHostRole || !window.driftHost) return
    const session = new HostCaptureSession(window.driftHost)
    session.start()
    return () => session.dispose()
  }, [bridge, isHostRole])

  // Surface connection transitions as small toasts.
  const link = state?.controller.link
  useEffect(() => {
    if (!state || !link) return
    if (link.status === 'live' && lastLinkStatusRef.current !== 'live') {
      showToast(`Connected to ${link.host?.name ?? 'your other computer'}.`, 'success')
    }
    lastLinkStatusRef.current = link.status
  }, [link, state, showToast])

  const controlError = state?.controller.controlError ?? null
  useEffect(() => {
    if (controlError) showToast(controlError, 'error')
  }, [controlError, showToast])

  // Close the pairing dialog as soon as the link is live; show errors in place.
  useEffect(() => {
    if (!state) return
    const currentLink = state.controller.link
    if (pairTarget) {
      if (currentLink.status === 'live') {
        setPairTarget(null)
        setPairCode('')
        setPairError(null)
      } else if ((currentLink.status === 'error' || currentLink.status === 'closed') && currentLink.error) {
        setPairError(currentLink.error)
      }
      return
    }
    // A remembered token was rejected (for example, the Mac generated a new
    // pairing). Reopen the dialog in code mode for the same host.
    if (currentLink.status === 'error' && currentLink.errorCode === 'not-paired' && currentLink.host && currentLink.address && currentLink.port) {
      setPairTarget({
        hostId: currentLink.host.id || null,
        name: currentLink.host.name,
        platform: currentLink.host.platform,
        address: currentLink.address,
        port: currentLink.port,
      })
      setPairCode('')
      setPairError(currentLink.error)
    }
  }, [pairTarget, link])

  const navigate = async (next: View): Promise<void> => {
    if (!state || next === view) return
    if (next === 'settings') {
      setView('settings')
      return
    }
    const previous = view
    setView(next)
    const targetRole: Role = next === 'share' ? 'host' : 'controller'
    if (state.settings.role !== targetRole) {
      try {
        await bridge.setRole(targetRole)
      } catch (error) {
        setView(previous)
        showToast(error instanceof Error ? error.message : 'Could not switch modes.', 'error')
      }
    }
  }

  const handleConnectHost = (host: DiscoveredHost): void => {
    setPairError(null)
    if (host.paired) {
      bridge
        .connect({
          hostId: host.id,
          name: host.name,
          platform: host.platform,
          address: host.address,
          port: host.port,
        })
        .catch((error) => showToast(error instanceof Error ? error.message : 'Could not reach that computer.', 'error'))
      return
    }
    setPairTarget({
      hostId: host.id,
      name: host.name,
      platform: host.platform,
      address: host.address,
      port: host.port,
    })
    setPairCode('')
  }

  const closePairModal = (): void => {
    setPairTarget(null)
    setPairCode('')
    setPairError(null)
    void bridge.cancelConnect().catch(() => undefined)
  }

  const handleCodeChange = (value: string): void => {
    setPairCode(value)
    if (pairError) setPairError(null)
  }

  const submitPair = (): void => {
    if (!pairTarget || pairCode.length !== 6) return
    setPairError(null)
    bridge
      .connect({
        hostId: pairTarget.hostId,
        name: pairTarget.name,
        platform: pairTarget.platform,
        address: pairTarget.address,
        port: pairTarget.port,
        code: pairCode,
      })
      .catch((error) => setPairError(error instanceof Error ? error.message : 'Could not pair. Try again.'))
  }

  const handleManualSubmit = (address: string, port: number): void => {
    setManualOpen(false)
    const targetPlatform: OSPlatform = (state?.platform ?? bridge.platform) === 'darwin' ? 'win32' : 'darwin'
    setPairTarget({
      hostId: null,
      name: targetPlatform === 'darwin' ? 'Mac' : 'PC',
      platform: targetPlatform,
      address,
      port,
    })
    setPairCode('')
    setPairError(null)
  }

  const submitting = Boolean(pairTarget) && (link?.status === 'pairing' || link?.status === 'connecting')

  if (!state) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <BrandMark size={46} />
          {bootError ? (
            <>
              <h1>Drift could not start</h1>
              <p>{bootError}</p>
              <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
                Try again
              </button>
            </>
          ) : (
            <>
              <h1>Waking up Drift</h1>
              <p>Getting your Wi-Fi and preview window ready.</p>
              <span className="boot-loader" />
            </>
          )}
        </div>
      </div>
    )
  }

  const isHost = state.settings.role === 'host'
  const sharingLabel = state.platform === 'darwin' ? 'Share this Mac' : state.platform === 'win32' ? 'Share this PC' : 'Share this computer'
  const controllerLive = state.controller.link.status === 'live'
  const activeController = state.host.activeController
  const primaryAddress = state.host.addresses[0] ?? state.network.addresses[0] ?? null
  const sidebarStatus = getSidebarStatus(state)

  const switchDemoPlatform = (next: 'win32' | 'darwin'): void => {
    if (next === state.platform) return
    setPairTarget(null)
    setManualOpen(false)
    setPairCode('')
    setPairError(null)
    ;(bridge as DemoBridge).setDemoPlatform(next)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <BrandMark size={31} />
          <span className="brand-word">drift</span>
          <span className="brand-tag">KVM</span>
        </div>

        <div className="sidebar-device">
          <OsBadge platform={state.platform} />
          <div className="sidebar-device-copy">
            <strong>{state.device.name}</strong>
            <span>
              This {state.platform === 'darwin' ? 'Mac' : state.platform === 'win32' ? 'PC' : 'computer'} ·{' '}
              {state.platform === 'darwin' ? 'macOS' : state.platform === 'win32' ? 'Windows' : 'Desktop'}
            </span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <span className="nav-label">Workspace</span>
          <button
            type="button"
            className={joinClasses('nav-item', view === 'connect' && 'is-active')}
            aria-current={view === 'connect' ? 'page' : undefined}
            onClick={() => void navigate('connect')}
          >
            <span className="nav-icon">
              <MonitorSmartphone size={18} strokeWidth={2} />
            </span>
            <span className="nav-text">Connect</span>
            {controllerLive && <span className="nav-badge-dot" />}
          </button>
          <button
            type="button"
            className={joinClasses('nav-item', view === 'share' && 'is-active')}
            aria-current={view === 'share' ? 'page' : undefined}
            onClick={() => void navigate('share')}
          >
            <span className="nav-icon">
              <RadioTower size={18} strokeWidth={2} />
            </span>
            <span className="nav-text">{sharingLabel}</span>
            {isHost && state.host.running && <span className="nav-badge-dot is-lime" />}
          </button>

          <span className="nav-label second">App</span>
          <button
            type="button"
            className={joinClasses('nav-item', view === 'settings' && 'is-active')}
            aria-current={view === 'settings' ? 'page' : undefined}
            onClick={() => setView('settings')}
          >
            <span className="nav-icon">
              <SettingsIcon size={18} strokeWidth={2} />
            </span>
            <span className="nav-text">Settings</span>
          </button>
        </nav>

        <div className="sidebar-spacer" />

        <div className={joinClasses('sidebar-status', sidebarStatus.tone)}>
          <div className="sidebar-status-top">
            <span className="sidebar-status-dot" />
            <strong>{sidebarStatus.title}</strong>
          </div>
          <span className="sidebar-status-sub">{sidebarStatus.subtitle}</span>
        </div>

        {bridge.isDemo && (
          <div className="demo-switcher">
            <div className="demo-switcher-head">
              <Sparkles size={13} strokeWidth={2.1} />
              <span>Demo preview</span>
            </div>
            <div className="demo-platforms" role="group" aria-label="Preview as Windows or Mac">
              <button
                type="button"
                className={joinClasses(state.platform !== 'darwin' && 'is-active')}
                onClick={() => switchDemoPlatform('win32')}
              >
                <Monitor size={13} strokeWidth={2.1} />
                Windows
              </button>
              <button
                type="button"
                className={joinClasses(state.platform === 'darwin' && 'is-active')}
                onClick={() => switchDemoPlatform('darwin')}
              >
                <Apple size={13} strokeWidth={2.1} />
                Mac
              </button>
            </div>
            <span className="demo-switcher-note">Browser demo. Input hooks run in the desktop app.</span>
          </div>
        )}

        <div className="sidebar-foot">
          <span>
            <ShieldCheck size={12} strokeWidth={2.2} />
            Local Wi-Fi only
          </span>
          <span>v{state.version}</span>
        </div>
      </aside>

      <main className="app-main">
        <header className="topbar">
          <div className="topbar-crumbs">
            <span className="topbar-brand">Drift</span>
            <ChevronRight size={13} strokeWidth={2.2} />
            <span>{view === 'connect' ? 'Connect' : view === 'share' ? sharingLabel : 'Settings'}</span>
          </div>
          <div className="topbar-right">
            {controllerLive && (
              <span className="top-chip is-live">
                <span className="top-chip-dot" />
                {state.controller.controlling ? 'In control' : `Connected to ${state.controller.link.host?.name ?? 'computer'}`}
              </span>
            )}
            {!controllerLive && isHost && activeController && (
              <span className="top-chip is-live">
                <span className="top-chip-dot" />
                {activeController.name} connected
              </span>
            )}
            <span className="top-chip top-chip-net">
              <Wifi size={13} strokeWidth={2.2} />
              {isHost && primaryAddress ? primaryAddress : 'Wi-Fi · local network'}
            </span>
          </div>
        </header>

        <div className="app-content" ref={contentRef}>
          {view === 'connect' && (
            <ConnectPage
              state={state}
              bridge={bridge}
              modalOpen={Boolean(pairTarget) || manualOpen}
              onConnectHost={handleConnectHost}
              onOpenManual={() => setManualOpen(true)}
              onToast={showToast}
            />
          )}
          {view === 'share' && <SharePage state={state} bridge={bridge} onToast={showToast} />}
          {view === 'settings' && <SettingsPage state={state} bridge={bridge} onToast={showToast} />}
        </div>
      </main>

      {bridge.isDemo && state.controller.pipVisible && state.controller.link.host && (
        <DemoPip state={state} bridge={bridge} />
      )}

      {pairTarget && (
        <PairModal
          target={pairTarget}
          code={pairCode}
          error={pairError}
          submitting={submitting}
          demo={bridge.isDemo}
          onCodeChange={handleCodeChange}
          onSubmit={submitPair}
          onClose={closePairModal}
        />
      )}

      {manualOpen && (
        <ManualModal
          defaultName={state.platform === 'darwin' ? 'your PC' : 'your Mac'}
          onClose={() => setManualOpen(false)}
          onSubmit={handleManualSubmit}
        />
      )}

      {toast && (
        <div className={joinClasses('toast', `toast-${toast.tone}`)} role="status" key={toast.id}>
          <span className="toast-icon">
            {toast.tone === 'success' ? <Check size={15} strokeWidth={2.6} /> : toast.tone === 'error' ? <AlertTriangle size={15} strokeWidth={2.2} /> : <Info size={15} strokeWidth={2.2} />}
          </span>
          <span className="toast-text">{toast.message}</span>
          <button type="button" className="toast-x" aria-label="Dismiss notification" onClick={() => setToast(null)}>
            <X size={14} strokeWidth={2.3} />
          </button>
        </div>
      )}
    </div>
  )
}

function getSidebarStatus(state: AppState): { tone: string; title: string; subtitle: string } {
  const { controller, host, settings } = state
  const link = controller.link
  if (settings.role === 'controller') {
    if (link.status === 'live' && link.host) {
      return {
        tone: 'is-live',
        title: controller.controlling ? `On ${link.host.name}` : `${link.host.name} connected`,
        subtitle: controller.controlling ? 'Keyboard + mouse forwarded' : `Cross the ${settings.edge} edge to enter`,
      }
    }
    if ((link.status === 'pairing' || link.status === 'connecting') && link.host) {
      return { tone: 'is-pending', title: `Reaching ${link.host.name}…`, subtitle: 'Pairing over Wi-Fi' }
    }
    if ((link.status === 'error' || link.status === 'closed') && link.error) {
      return { tone: 'is-error', title: 'Not connected', subtitle: link.errorCode === 'not-paired' ? 'Pair again with the code' : 'Check the connection' }
    }
    return { tone: 'is-idle', title: 'Not connected', subtitle: 'Pick a nearby screen to start' }
  }
  if (host.activeController) {
    return {
      tone: 'is-live',
      title: `${host.activeController.name} connected`,
      subtitle: host.activeController.controlling ? `In control of this ${state.platform === 'darwin' ? 'Mac' : 'PC'}` : 'Screen link open',
    }
  }
  if (host.running && host.enabled) {
    return {
      tone: 'is-host',
      title: 'Visible on Wi-Fi',
      subtitle: host.addresses[0] ? `${host.addresses[0]} · port ${host.port}` : `Port ${host.port}`,
    }
  }
  return { tone: 'is-idle', title: 'Sharing paused', subtitle: 'Turn sharing on to connect' }
}

function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#FF6B3D" />
        <path d="M7.5 11.6h9.9a4.4 4.4 0 0 1 0 8.8H7.5" fill="none" stroke="#1B1D18" strokeWidth="3.3" strokeLinecap="round" />
        <circle cx="23.7" cy="11.6" r="2.5" fill="#1B1D18" />
      </svg>
    </span>
  )
}

function OsBadge({ platform }: { platform: OSPlatform }) {
  if (platform === 'darwin') {
    return (
      <span className="os-badge is-mac" aria-hidden="true">
        <Apple size={18} strokeWidth={1.9} />
      </span>
    )
  }
  if (platform === 'win32') {
    return (
      <span className="os-badge is-win" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="17" height="17">
          <rect x="2" y="2" width="7.2" height="7.2" rx="1.2" fill="currentColor" />
          <rect x="10.8" y="2" width="7.2" height="7.2" rx="1.2" fill="currentColor" />
          <rect x="2" y="10.8" width="7.2" height="7.2" rx="1.2" fill="currentColor" />
          <rect x="10.8" y="10.8" width="7.2" height="7.2" rx="1.2" fill="currentColor" />
        </svg>
      </span>
    )
  }
  return (
    <span className="os-badge is-other" aria-hidden="true">
      <Monitor size={18} strokeWidth={1.9} />
    </span>
  )
}
