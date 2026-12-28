import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import type { Edge, OSPlatform } from '@shared/types'
import { capitalize, joinClasses } from '../lib/ui'

interface Props {
  edge: Edge
  otherName: string
  platform: OSPlatform
  onChange: (edge: Edge) => void
}

const EDGE_ICONS: Record<Edge, typeof ArrowRight> = {
  left: ArrowLeft,
  right: ArrowRight,
  top: ArrowUp,
  bottom: ArrowDown,
}

export function EdgeCard({ edge, otherName, platform, onChange }: Props) {
  const otherNoun = otherName || 'Mac'
  const thisLabel = platform === 'darwin' ? 'This Mac' : platform === 'win32' ? 'This PC' : 'This computer'
  const options: Edge[] = ['top', 'left', 'right', 'bottom']

  return (
    <section className="card edge-card">
      <div className="card-head">
        <div>
          <h2>Switch at the edge</h2>
          <p>
            Leave this screen on the <strong>{edge}</strong> to enter {otherNoun}.
          </p>
        </div>
      </div>

      <div className="edge-map" role="group" aria-label="Choose the edge that connects to your other computer">
        {options.map((option) => {
          const Icon = EDGE_ICONS[option]
          const active = edge === option
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              className={joinClasses('edge-btn', `edge-${option}`, active && 'is-active')}
              onClick={() => onChange(option)}
            >
              {option === 'left' && <Icon size={14} strokeWidth={2.4} />}
              <span>{capitalize(option)}</span>
              {option !== 'left' && <Icon size={14} strokeWidth={2.4} />}
            </button>
          )
        })}

        <div className="edge-monitor">
          <div className="edge-monitor-screen">
            <div className="edge-monitor-top">
              <i />
              <span>{thisLabel}</span>
            </div>
            <div className="edge-monitor-window">
              <span className="em-line w-65" />
              <span className="em-line w-40" />
              <div className="em-blocks">
                <i />
                <i />
                <i />
              </div>
            </div>
            <span className={`edge-spark edge-spark-${edge}`} />
          </div>
          <div className="edge-monitor-neck" />
          <div className="edge-monitor-foot" />
        </div>
      </div>
    </section>
  )
}
