import { useEffect, useState } from 'react'
import { Check, Info, Laptop, Save, ShieldCheck } from 'lucide-react'
import type { DriftBridge } from '@shared/api'
import type { AppState } from '@shared/types'
import { EdgeCard } from '../components/EdgeCard'
import { PreviewCard } from '../components/PreviewCard'
import { deviceNoun, osName } from '../lib/ui'

interface Props {
  state: AppState
  bridge: DriftBridge
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void
}

export function SettingsPage({ state, bridge, onToast }: Props) {
  const { settings, device, platform } = state
  const [name, setName] = useState(device.name)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setName(device.name)
  }, [device.name])

  const dirty = name.trim() !== device.name && name.trim().length > 0
  const otherNoun = deviceNoun(platform === 'darwin' ? 'win32' : 'darwin')

  const saveName = async (): Promise<void> => {
    if (!dirty || saving) return
    setSaving(true)
    try {
      await bridge.setDeviceName(name)
      onToast('Device name saved.', 'success')
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not save the name.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div className="page-head-copy">
          <span className="eyebrow">
            <span className="eyebrow-mark" />
            Preferences
          </span>
          <h1>
            Shape it to <em>your desk.</em>
          </h1>
          <p>Choose how the preview looks, which edge hands off control, and what your other computer calls this one.</p>
        </div>
      </header>

      <div className="settings-stack">
        <PreviewCard state={state} bridge={bridge} wide />

        <div className="settings-two-col">
          <EdgeCard
            edge={settings.edge}
            otherName={`your ${otherNoun}`}
            platform={platform}
            onChange={(edge) => void bridge.setEdge(edge)}
          />

          <section className="card shortcuts-card">
            <div className="card-head">
              <div>
                <h2>While you’re in control</h2>
                <p>Two shortcuts work no matter which app is focused on your {otherNoun}.</p>
              </div>
            </div>
            <div className="shortcut-list">
              <div className="shortcut-row">
                <div>
                  <strong>Release control</strong>
                  <span>Jump back to this {deviceNoun(platform)} and hide the preview.</span>
                </div>
                <span className="shortcut-keys">
                  <kbd>{platform === 'darwin' ? '⌃' : 'Ctrl'}</kbd>
                  <kbd>{platform === 'darwin' ? '⌥' : 'Alt'}</kbd>
                  <kbd>Space</kbd>
                </span>
              </div>
              <div className="shortcut-row">
                <div>
                  <strong>Grow or shrink preview</strong>
                  <span>Adjusts the window while it is on screen.</span>
                </div>
                <span className="shortcut-keys">
                  <kbd>{platform === 'darwin' ? '⌃' : 'Ctrl'}</kbd>
                  <kbd>{platform === 'darwin' ? '⌥' : 'Alt'}</kbd>
                  <kbd>+</kbd>
                  <span className="key-or">/</span>
                  <kbd>−</kbd>
                </span>
              </div>
              <div className="shortcut-row">
                <div>
                  <strong>Come back from the {otherNoun}</strong>
                  <span>Push the pointer into the edge facing this screen.</span>
                </div>
                <span className="shortcut-keys">
                  <kbd className="wide">Edge</kbd>
                </span>
              </div>
            </div>
          </section>
        </div>

        <div className="settings-two-col bottom">
          <section className="card device-card">
            <div className="card-head">
              <div>
                <h2>This computer</h2>
                <p>The name your other computer sees when it scans.</p>
              </div>
              <span className="card-chip">
                <Laptop size={14} strokeWidth={2.1} />
                {osName(platform)}
              </span>
            </div>
            <div className="device-name-row">
              <label className="field grow">
                <span>Device name</span>
                <input
                  value={name}
                  maxLength={40}
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void saveName()
                  }}
                  placeholder="My computer"
                />
              </label>
              <button type="button" className="btn-primary btn-sm" disabled={!dirty || saving} onClick={() => void saveName()}>
                {dirty ? <Save size={15} strokeWidth={2.2} /> : <Check size={15} strokeWidth={2.4} />}
                {saving ? 'Saving…' : dirty ? 'Save name' : 'Saved'}
              </button>
            </div>
          </section>

          <section className="card about-card">
            <div className="card-head">
              <div>
                <h2>About Drift</h2>
                <p>Private by design: your computers talk to each other directly.</p>
              </div>
              <span className="card-chip is-ok">
                <ShieldCheck size={14} strokeWidth={2.1} />
                v{state.version}
              </span>
            </div>
            <div className="about-rows">
              <div>
                <span>Transport</span>
                <strong>Direct over Wi-Fi</strong>
              </div>
              <div>
                <span>Video &amp; input</span>
                <strong>Encrypted peer-to-peer</strong>
              </div>
              <div>
                <span>Ports</span>
                <strong>
                  TCP {settings.tcpPort} · UDP {settings.discoveryPort}
                </strong>
              </div>
            </div>
            <div className="about-note">
              <Info size={14} strokeWidth={2.1} />
              <span>No account, no cloud relay. Both computers need to be on the same trusted Wi-Fi.</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
