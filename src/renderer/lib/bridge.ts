import type { DriftBridge } from '@shared/api'
import { createDemoBridge } from './demoBridge'

let demo: DriftBridge | null = null

export function getBridge(): DriftBridge {
  if (window.drift) return window.drift
  if (!demo) demo = createDemoBridge()
  return demo
}
