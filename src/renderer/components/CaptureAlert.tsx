import { AlertTriangle } from 'lucide-react'

export interface CaptureAlertAction {
  label: string
  onClick: () => void
  disabled?: boolean
  ariaLabel?: string
}

interface Props {
  title: string
  message: string
  actions: CaptureAlertAction[]
}

/** Inline warning shown when input capture or a macOS permission is missing. */
export function CaptureAlert({ title, message, actions }: Props) {
  return (
    <div className="capture-alert" role="alert">
      <span className="capture-alert-icon" aria-hidden="true">
        <AlertTriangle size={17} strokeWidth={2.1} />
      </span>
      <div className="capture-alert-copy">
        <strong>{title}</strong>
        <span>{message}</span>
      </div>
      <div className="capture-alert-actions">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            className="btn-primary btn-sm"
            onClick={action.onClick}
            disabled={action.disabled}
            aria-label={action.ariaLabel}
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}
