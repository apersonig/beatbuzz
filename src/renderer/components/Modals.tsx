import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  AlertCircle,
  Apple,
  ArrowRight,
  KeyRound,
  Link2,
  LoaderCircle,
  Monitor,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { deviceNoun, joinClasses, type PairTarget } from '../lib/ui'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * Keeps keyboard focus inside a modal dialog: focus moves to the primary input
 * on open, Tab and Shift+Tab cycle inside the dialog, Escape closes it, and the
 * previously focused control gets focus back when the dialog closes.
 */
function useModalFocus(
  modalRef: RefObject<HTMLDivElement | null>,
  initialRef: RefObject<HTMLInputElement | null> | null,
  onClose: () => void,
): void {
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusTimer = window.setTimeout(() => {
      const root = modalRef.current
      if (!root) return
      const target = initialRef?.current ?? root.querySelector<HTMLElement>(FOCUSABLE)
      target?.focus()
    }, 60)

    const onKey = (event: KeyboardEvent): void => {
      const root = modalRef.current
      if (!root) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (event.shiftKey) {
        if (!active || active === first || !root.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (!active || active === last || !root.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(focusTimer)
      window.removeEventListener('keydown', onKey, true)
      if (previous && document.contains(previous)) previous.focus()
    }
    // The dialog mounts once; onClose is read through a ref so a new callback
    // identity from the parent does not reset focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}

/* -------------------------------- Pair modal ------------------------------- */

interface PairModalProps {
  target: PairTarget
  code: string
  error: string | null
  submitting: boolean
  demo: boolean
  onCodeChange: (value: string) => void
  onSubmit: () => void
  onClose: () => void
}

export function PairModal({ target, code, error, submitting, demo, onCodeChange, onSubmit, onClose }: PairModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const otherNoun = deviceNoun(target.platform)
  const digits = code.padEnd(6, ' ').slice(0, 6).split('')
  const canSubmit = code.length === 6 && !submitting
  useModalFocus(modalRef, inputRef, onClose)

  useEffect(() => {
    if (code.length === 6 && !submitting && !error) onSubmit()
    // Auto-submit only when six digits are present and there is no pending error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal pair-modal" ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="pair-title">
        <button className="modal-x" type="button" onClick={onClose} aria-label="Close pairing dialog">
          <X size={17} strokeWidth={2.2} />
        </button>

        <div className="pair-illustration" aria-hidden="true">
          <span className="pair-node">
            <Monitor size={22} strokeWidth={1.9} />
          </span>
          <span className="pair-wire">
            <span className="pair-wire-dot" />
            <Link2 size={15} strokeWidth={2.2} />
          </span>
          <span className={joinClasses('pair-node', target.platform === 'darwin' ? 'is-mac' : 'is-win')}>
            {target.platform === 'darwin' ? <Apple size={23} strokeWidth={1.9} /> : <Monitor size={22} strokeWidth={1.9} />}
          </span>
        </div>

        <span className="eyebrow modal-eyebrow">
          <KeyRound size={13} strokeWidth={2.2} />
          One-time pairing
        </span>
        <h2 id="pair-title">Pair with {target.name}</h2>
        <p className="modal-sub">
          Open Drift on your {otherNoun} and type the 6-digit code shown on its Share screen.
        </p>

        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (canSubmit) onSubmit()
          }}
        >
          <div
            className={joinClasses('code-boxes', error && 'has-error', submitting && 'is-busy')}
            onClick={() => inputRef.current?.focus()}
          >
            {digits.map((digit, index) => (
              <span
                key={index}
                className={joinClasses(
                  'code-box',
                  digit.trim() ? 'is-filled' : '',
                  index === Math.min(code.length, 5) && !submitting && code.length < 6 ? 'is-current' : '',
                  index === 2 ? 'group-end' : '',
                )}
              >
                {digit.trim() ? digit : ''}
              </span>
            ))}
            <input
              ref={inputRef}
              className="code-input"
              value={code}
              onChange={(event) => onCodeChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="6-digit pairing code"
              disabled={submitting}
            />
          </div>

          {error ? (
            <div className="modal-error" role="alert">
              <AlertCircle size={15} strokeWidth={2.2} />
              <span>{error}</span>
            </div>
          ) : demo ? (
            <div className="demo-pill">
              <Sparkles size={14} strokeWidth={2.1} />
              Demo preview: any 6 digits will connect.
            </div>
          ) : (
            <div className="modal-hint">The code is on the other computer’s Drift window.</div>
          )}

          <button className="btn-primary btn-wide" type="submit" disabled={!canSubmit}>
            {submitting ? (
              <>
                <LoaderCircle size={17} className="spin" />
                Pairing…
              </>
            ) : (
              <>
                Pair &amp; connect
                <ArrowRight size={17} strokeWidth={2.3} />
              </>
            )}
          </button>
        </form>

        <div className="modal-foot">
          <ShieldCheck size={14} strokeWidth={2.1} />
          <span>The code proves you are at the other computer. It never leaves this Wi-Fi.</span>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------- Manual modal ------------------------------ */

interface ManualModalProps {
  defaultName: string
  onClose: () => void
  onSubmit: (address: string, port: number) => void
}

export function ManualModal({ defaultName, onClose, onSubmit }: ManualModalProps) {
  const [address, setAddress] = useState('')
  const [port, setPort] = useState('47821')
  const [error, setError] = useState<string | null>(null)
  const modalRef = useRef<HTMLDivElement | null>(null)
  const addressRef = useRef<HTMLInputElement | null>(null)
  useModalFocus(modalRef, addressRef, onClose)

  const submit = (): void => {
    const clean = address.trim().replace(/^wss?:\/\//i, '').replace(/\/.*$/, '')
    if (!clean || /\s/.test(clean)) {
      setError('Enter the Wi-Fi address shown on the other computer.')
      return
    }
    const portNumber = Number(port)
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      setError('Enter a port between 1 and 65535. The default is 47821.')
      return
    }
    onSubmit(clean, portNumber)
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal manual-modal" ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="manual-title">
        <button className="modal-x" type="button" onClick={onClose} aria-label="Close">
          <X size={17} strokeWidth={2.2} />
        </button>
        <span className="eyebrow modal-eyebrow">Direct connection</span>
        <h2 id="manual-title">Connect by address</h2>
        <p className="modal-sub">
          If {defaultName} is not in the nearby list, type the Wi-Fi address shown on its Share screen.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <label className="field">
            <span>Wi-Fi address</span>
            <input
              ref={addressRef}
              value={address}
              onChange={(event) => {
                setAddress(event.target.value)
                setError(null)
              }}
              placeholder="192.168.1.42"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              inputMode="url"
            />
          </label>
          <label className="field">
            <span>Port</span>
            <input
              value={port}
              onChange={(event) => {
                setPort(event.target.value.replace(/\D/g, '').slice(0, 5))
                setError(null)
              }}
              placeholder="47821"
              inputMode="numeric"
            />
          </label>
          {error && (
            <div className="modal-error" role="alert">
              <AlertCircle size={15} strokeWidth={2.2} />
              <span>{error}</span>
            </div>
          )}
          <button className="btn-primary btn-wide" type="submit">
            Continue to code
            <ArrowRight size={17} strokeWidth={2.3} />
          </button>
        </form>
        <div className="modal-foot">
          <span>Find both numbers next to the pairing code in Drift.</span>
        </div>
      </div>
    </div>
  )
}
