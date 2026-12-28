import { useCallback, useEffect, useRef, useState } from 'react'
import {
  LoaderCircle,
  Minus,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react'
import type { PipLinkEvent, PipPairedEvent } from '@shared/api'
import type { ControlStartEvent } from '@shared/api'
import type { PipStateUpdate, RemoteInputEvent } from '@shared/types'
import { PipConnection } from './lib/pipConnection'

const INITIAL_STATE: PipStateUpdate = {
  active: false,
  pinned: false,
  linkStatus: 'connecting',
  hostName: null,
  error: null,
}

type ControllerPlatform = 'win32' | 'darwin' | 'other'

export function PipApp() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const connectionRef = useRef<PipConnection | null>(null)
  const bridgeRef = useRef(window.driftPip ?? null)
  const [pipState, setPipState] = useState<PipStateUpdate>(INITIAL_STATE)
  const [hostName, setHostName] = useState('Other computer')
  const [platform, setPlatform] = useState<ControllerPlatform>('win32')
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [videoReady, setVideoReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resizing, setResizing] = useState(false)

  useEffect(() => {
    const bridge = bridgeRef.current
    if (!bridge) {
      setError('The preview window is available in the desktop app.')
      return
    }
    const connection = new PipConnection({
      onLink: (event: PipLinkEvent) => {
        bridge.sendLink(event)
        if (event.status === 'error' || event.status === 'closed') setError(event.error ?? 'The link closed.')
        else if (event.status === 'live') setError(null)
      },
      onPaired: (event: PipPairedEvent) => bridge.sendPaired(event),
      onVideo: (nextStream) => {
        setStream(nextStream)
        if (!nextStream) setVideoReady(false)
      },
      onVideoReady: (width, height) => bridge.sendMediaInfo(width, height),
      onHostName: (name) => setHostName(name || 'Other computer'),
      onControlReturn: () => bridge.sendControlReturn(),
      onControlDenied: (reason, message) => bridge.sendControlDenied(reason, message),
    })
    connectionRef.current = connection

    const unsubs = [
      bridge.onConnect(({ config }) => {
        setError(null)
        setVideoReady(false)
        setStream(null)
        setHostName(config.name || 'Other computer')
        setPlatform(config.client.platform === 'darwin' ? 'darwin' : config.client.platform === 'win32' ? 'win32' : 'other')
        setPipState((prev) => ({ ...prev, hostName: config.name || null, error: null }))
        connection.connect(config)
      }),
      bridge.onState((state) => setPipState(state)),
      bridge.onInput((event: RemoteInputEvent) => connection.sendInput(event)),
      bridge.onControlStart((event: ControlStartEvent) => connection.sendControlStart(event.edge, event.y)),
      bridge.onControlEnd(() => connection.sendControlEnd()),
      bridge.onDisconnect(() => {
        connection.disconnect()
        setStream(null)
        setVideoReady(false)
      }),
    ]
    bridge.ready()
    return () => {
      for (const unsub of unsubs) unsub()
      connection.disconnect()
    }
  }, [])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !stream) return
    let cancelled = false
    let frameId = 0
    let rafId = 0
    let pollId: number | null = null
    video.srcObject = stream
    const connection = connectionRef.current
    const report = (): void => {
      if (cancelled || !connection) return
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoReady(true)
        connection.markFrame(video.videoWidth, video.videoHeight)
      }
    }
    const supportsFrameCallback = typeof video.requestVideoFrameCallback === 'function'
    const onFrame = (): void => {
      if (cancelled) return
      report()
      if (supportsFrameCallback) {
        frameId = video.requestVideoFrameCallback(() => onFrame())
      }
    }
    if (supportsFrameCallback) {
      frameId = video.requestVideoFrameCallback(() => onFrame())
    } else {
      pollId = window.setInterval(() => {
        report()
        if (video.readyState >= 2) window.clearInterval(pollId ?? undefined)
      }, 200)
      rafId = requestAnimationFrame(function loop() {
        if (cancelled) return
        report()
        rafId = requestAnimationFrame(loop)
      })
    }
    const play = (): void => {
      report()
      void video.play().catch(() => undefined)
    }
    video.addEventListener('loadedmetadata', play)
    video.addEventListener('resize', play)
    play()
    return () => {
      cancelled = true
      video.removeEventListener('loadedmetadata', play)
      video.removeEventListener('resize', play)
      if (frameId) video.cancelVideoFrameCallback(frameId)
      cancelAnimationFrame(rafId)
      if (pollId !== null) window.clearInterval(pollId)
      if (video.srcObject === stream) video.srcObject = null
    }
  }, [stream])

  const stepWidth = useCallback((direction: 1 | -1) => {
    const bridge = bridgeRef.current
    if (!bridge) return
    const current = window.innerWidth
    const step = Math.max(28, Math.round(current * 0.08))
    bridge.sendResize(current + step * direction, true)
  }, [])

  const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const bridge = bridgeRef.current
    if (!bridge || pipState.active) return
    event.preventDefault()
    event.stopPropagation()
    const target = event.currentTarget
    const startX = event.screenX
    const startWidth = window.innerWidth
    let latest = startWidth
    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      // ignore
    }
    setResizing(true)
    const onMove = (moveEvent: PointerEvent): void => {
      latest = Math.max(240, Math.round(startWidth + (moveEvent.screenX - startX)))
      bridge.sendResize(latest, false)
    }
    const onUp = (): void => {
      setResizing(false)
      bridge.sendResize(latest, true)
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
  }, [pipState.active])

  const active = pipState.active
  const isMacController = platform === 'darwin'
  // The main process confirms "live" from decoded frames or the control channel;
  // trust it so a preview window that has not painted yet still shows as live.
  const status = error ? 'error' : videoReady || pipState.linkStatus === 'live' ? 'live' : 'connecting'
  const displayName = pipState.hostName || hostName

  return (
    <div className={`pip-root ${active ? 'is-active' : 'is-idle'} ${resizing ? 'is-resizing' : ''}`}>
      <div className={`pip-shell pip-status-${status}`}>
        {stream ? (
          <video ref={videoRef} className="pip-video" autoPlay muted playsInline />
        ) : (
          <div className="pip-placeholder" aria-hidden="true">
            <div className="pip-orb pip-orb-a" />
            <div className="pip-orb pip-orb-b" />
            <div className="pip-orb pip-orb-c" />
          </div>
        )}

        {status === 'connecting' && !error && (
          <div className="pip-center-state">
            <span className="pip-loader">
              <LoaderCircle size={19} strokeWidth={2.2} />
            </span>
            <div>
              <strong>{stream ? 'Waking up the picture' : `Linking to ${displayName}`}</strong>
              <span>Direct over Wi-Fi</span>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="pip-center-state pip-center-error">
            <span className="pip-error-icon">
              {error?.toLowerCase().includes('screen') ? <RotateCcw size={19} /> : <WifiOff size={19} />}
            </span>
            <div>
              <strong>Preview paused</strong>
              <span>{error}</span>
            </div>
          </div>
        )}

        <div className="pip-scrim pip-scrim-top" aria-hidden="true" />
        <div className="pip-scrim pip-scrim-bottom" aria-hidden="true" />

        <div className="pip-topbar">
          <div className="pip-identity">
            <span className={`pip-dot ${status === 'live' ? 'is-live' : ''}`} />
            <span className="pip-name">{displayName}</span>
            {status === 'live' && !active && <span className="pip-tag">Live</span>}
          </div>
          {active ? (
            <span className="pip-control-pill">
              <span className="pip-control-dot" />
              In control
            </span>
          ) : (
            <div className="pip-actions">
              <button className="pip-btn" type="button" onClick={() => stepWidth(-1)} aria-label="Make preview smaller" title="Smaller">
                <Minus size={15} strokeWidth={2.4} />
              </button>
              <button className="pip-btn" type="button" onClick={() => stepWidth(1)} aria-label="Make preview larger" title="Larger">
                <Plus size={15} strokeWidth={2.4} />
              </button>
              <button
                className={`pip-btn ${pipState.pinned ? 'is-on' : ''}`}
                type="button"
                onClick={() => bridgeRef.current?.sendTogglePin()}
                aria-label={pipState.pinned ? 'Unpin preview' : 'Keep preview open'}
                title={pipState.pinned ? 'Hide when idle' : 'Keep preview open'}
              >
                {pipState.pinned ? <Pin size={14} strokeWidth={2.2} /> : <PinOff size={14} strokeWidth={2.2} />}
              </button>
              <button className="pip-btn pip-btn-close" type="button" onClick={() => bridgeRef.current?.sendHide()} aria-label="Hide preview" title="Hide preview">
                <X size={15} strokeWidth={2.4} />
              </button>
            </div>
          )}
        </div>

        <div className="pip-bottombar">
          {active ? (
            <>
              <span className="pip-hint-group">
                <span className="pip-keys">
                  {isMacController ? (
                    <>
                      <kbd>⌃</kbd>
                      <kbd>⌥</kbd>
                      <kbd>Space</kbd>
                    </>
                  ) : (
                    <>
                      <kbd>Ctrl</kbd>
                      <kbd>Alt</kbd>
                      <kbd>Space</kbd>
                    </>
                  )}
                </span>
                <span className="pip-hint-label">Release</span>
              </span>
              <span className="pip-hint-group pip-hint-right">
                <span className="pip-keys">
                  {isMacController ? (
                    <>
                      <kbd>⌃</kbd>
                      <kbd>⌥</kbd>
                      <kbd>+</kbd>
                      <span className="pip-key-sep">/</span>
                      <kbd>−</kbd>
                    </>
                  ) : (
                    <>
                      <kbd>Ctrl</kbd>
                      <kbd>Alt</kbd>
                      <kbd>+</kbd>
                      <span className="pip-key-sep">/</span>
                      <kbd>−</kbd>
                    </>
                  )}
                </span>
                <span className="pip-hint-label">Size</span>
              </span>
            </>
          ) : (
            <>
              <span className="pip-idle-note">Preview stays in the corner while you work</span>
              {!active && (
                <span
                  className="pip-grip"
                  role="separator"
                  aria-label="Drag to resize preview"
                  title="Drag to resize"
                  onPointerDown={startResize}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M11 4L4 11M11 8L8 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
