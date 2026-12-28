# Drift — a local KVM for Windows and macOS

Drift lets one keyboard and mouse drive a Windows PC and a Mac on the same Wi-Fi network, in either direction. Either computer can share its screen while the other one controls it. Move the pointer past the chosen screen edge and the other computer takes over. Its screen appears in a live, always-on-top preview window in the bottom-right corner of the controlling computer, and you can resize that window at any time.

No account, no cloud relay, no cables. Everything stays on your local network.

## What you need

- Two computers on the same Wi-Fi network: one Windows 10/11 PC and one Mac (macOS 12 or newer).
- Node.js 22 or newer to build or run from source.
- On a **Mac**, allow Drift in **System Settings → Privacy & Security → Accessibility** when it controls the other computer or when it is controlled, and in **Screen Recording** when it shares its screen.
- The first time Drift runs, Windows may show a firewall prompt for Node/Electron. Allow it on **Private networks** so discovery and the WebSocket port work.

## Quick start

```bash
npm install
```

### Try the interface in a browser (demo, no native input)

```bash
npm run dev:web
```

Open <http://localhost:3000>. This is a full interactive demo of the pairing, preview, sizing, pinning, Share and Settings screens, with a Windows/Mac switcher in the sidebar. Mouse and keyboard sharing itself needs the desktop app, because that part uses native Windows hooks and macOS event taps.

### Run the desktop app

```bash
npm run dev        # builds main/preload, starts Vite, launches Electron
```

or build once and start:

```bash
npm run build
npm start
```

### Using Drift

#### Windows PC controlling a Mac

1. On the **Mac**, open Drift. It starts on **Share this Mac** and shows a 6-digit pairing code. Keep it open.
2. On the **Windows PC**, open Drift, stay on **Connect**, and pick your Mac under **Nearby screens** (or use **Connect with address** with the Mac's IP and port `47821`).
3. Type the 6 digits. Drift proves the code with an HMAC handshake, pairs the two computers and remembers them for next time (both from the nearby list and from the same address typed with **Connect with address**).
4. Move the pointer past the edge selected in **Settings → Switch at the edge** (default: right edge of the PC). The Mac's screen appears in the preview window at the bottom right and your keyboard and mouse now control the Mac.
5. Push the pointer back into the Mac's facing edge, or press **Ctrl + Alt + Space**, to return to the PC.

#### Mac controlling a Windows PC

1. On the **Windows PC**, open Drift and choose **Share this PC** in the sidebar. Keep Drift open (it can sit behind other windows). It shows a 6-digit pairing code. Allow the Windows firewall prompt on **Private networks** if it appears.
2. On the **Mac**, open Drift and choose **Connect** in the sidebar. If macOS asks for **Accessibility**, allow Drift. The banner at the top of Connect has an **Allow input access** button for this. Drift needs this permission to notice the pointer at the screen edge and to capture your keys and clicks.
3. Pick your Windows PC under **Nearby screens** (or use **Connect with address** with the PC's IP and port `47821`) and type the 6 digits.
4. Move the pointer past the edge selected in **Settings → Switch at the edge** (default: right edge of the Mac). The PC's screen appears in the preview window at the bottom right, and your keyboard and mouse now control the PC.
5. Push the pointer back into the PC's facing edge, or press **⌃ + ⌥ + Space**, to return to the Mac.

Either computer can take either role. Use the sidebar to switch between **Connect** and **Share this Mac / Share this PC**. Pairing, the preview, sizing, pinning and shortcuts work the same way in both directions.

When a Mac controls a Windows PC, keys follow their physical position: `⌃` acts as `Ctrl`, `⌥` as `Alt`, and `⌘` as the Windows key. Use `⌃` for Ctrl shortcuts on the PC (for example `⌃ + C` to copy).

## The preview window

- Pops up in the bottom-right corner of the primary display when you enter the other computer.
- Shows the live screen over a direct WebRTC connection (H.264 is preferred when both sides support it).
- **Size**: drag the bottom-right corner grip, use the − / + buttons in its title strip, use the slider or **Compact / Balanced / Wide** presets in **Settings → Preview window**, or press **Ctrl + Alt + + / −** (⌃ + ⌥ + + / − on a Mac) while in control. Width is saved (280–960 px; the default is 430 px). The height follows the remote screen's shape, and the size is clamped so it always fits on screen.
- **Pin** keeps it visible after you return to your computer. A pinned preview is a normal topmost window: you can use its buttons and drag its grip, but clicks on the screen picture itself are not sent to the other computer. To control the other computer again, move past the edge once more. The edge crossing is ignored while the pointer is over the pinned preview.
- **Hide** (×) closes the preview until you enter the other computer again.
- While you are in control, the local pointer is hidden and captured, and the preview shows the **In control** badge. The preview stays on top of other windows.

Keyboard and mouse shortcuts while in control:

| Shortcut | Action |
| --- | --- |
| `Ctrl` + `Alt` + `Space` (Mac: `⌃` `⌥` `Space`) | Release control and return to your computer |
| `Ctrl` + `Alt` + `+` / `−` | Grow or shrink the preview |
| Push into the facing edge | Return to your computer |

## How it works

```
 Windows PC (controller)                             Mac (host)
 ───────────────────────                             ──────────
 low-level mouse/keyboard hooks                      UDP 47820: discovery
   │  edge crossing                                  TCP 47821: WebSocket (auth + signalling)
   ▼                                                   │
 main process ── IPC ──► PiP renderer ◄── WebSocket ──► HostServer (main process)
   ▲                         │                            │ signalling via IPC
   │ relative input          │ WebRTC offer/answer        ▼
   └─── PiP renderer ◄─── encrypted WebRTC ───────► Host capture renderer
        (video + control data channel)              getDisplayMedia → video track
                                                     data channel → TargetController
                                                     CGEventPost / SendInput
```

The roles can be swapped: a Mac can control a Windows PC with the same parts, and the target side then uses `SendInput` on Windows or `CGEventPost` on macOS. The diagram above uses the Windows-to-Mac direction as an example.

- **Discovery**: UDP broadcast on port 47820 (`drift-kvm` announce/discover packets). Hosts announce every 2 seconds; controllers probe every 2.8 seconds and drop hosts that stop answering.
- **Pairing and signalling**: a small WebSocket server on TCP 47821. The host sends a random nonce; the controller answers with `HMAC-SHA256(code_or_token, nonce)`. The 6-digit code is never sent over the network. A correct code issues a random 256-bit token stored on both sides. Wrong codes are rate-limited (6 per minute per address). Only one controller can be connected at a time.
- **Video and input**: peer-to-peer WebRTC with no STUN/TURN servers. Video is sent host → controller; input events travel controller → host on an encrypted ordered `RTCDataChannel` named `control`. No frame leaves your LAN.
- **Windows input**: Koffi FFI calls `SetWindowsHookExW(WH_MOUSE_LL / WH_KEYBOARD_LL)` for capture and `SendInput` / `SetCursorPos` for injection. While captured, the hidden cursor is pinned to the centre of the virtual desktop and the hook converts each move into a relative delta.
- **macOS input**: Koffi FFI calls `CGEventTapCreate` (HID level) for capture and `CGEventPost` + `CGWarpMouseCursorPosition` for injection. Controller shortcuts and edge detection use the same tracker logic as Windows.
- **Remote pointer mapping**: entering on the right edge of the controlling screen places the pointer just inside the target's left edge at the same relative height; left/top/bottom follow the same opposite-edge rule. Pushing the pointer back past that edge returns control and releases every held key and button on the remote side.
- **Settings**: stored in Electron's `userData` directory as `settings.json` (file mode 0600), including paired tokens.

## Permissions

- **macOS — Screen Recording**: needed to share the Mac's screen. Open Drift's **Share this Mac** page and use **Open Settings** if it is not granted. macOS applies a new Screen Recording grant only after Drift starts again: click **Restart Drift** in the alert (or quit and open Drift), then connect again.
- **macOS — Accessibility**: needed when the Mac controls another computer (to notice the edge crossing and forward keys and clicks) and when it is controlled (to inject input). As controller, use **Allow input access** in the banner on the Connect page. As host, use **Allow** on the Share page. If the banner stays after allowing it, click **Restart Drift**.
- **Drift still asks after a restart?** macOS ties each permission to the exact app it was granted to. Remove Drift with the **−** button in that System Settings list, add it again (or click **Open Settings** in Drift), allow it, and restart Drift. If a computer cannot share its screen, Drift shows a plain message naming that computer and the fix on both computers instead of the raw `Invalid capture constraints` error.
- **Windows**: no extra permission. Choose **Share this PC** to share it, or keep **Connect** to control the other computer. Low-level input hooks can be blocked by some security software. If capture fails, the Connect page shows the reason; add an exception for Drift/Electron if needed. If a window running as Administrator is focused, Windows may not deliver input sent by a non-elevated Drift; run Drift as Administrator if you need to control elevated apps.

## Security notes

- The only listening sockets are UDP 47820 and TCP 47821. Keep them on a trusted Wi-Fi network.
- The pairing code is a 6-digit secret used inside an HMAC proof, never in plain text. The issued token is 256 bits.
- Signalling runs over `ws://` on the LAN; the HMAC proof does not reveal the code or token. Screen video and input run over WebRTC's DTLS-encrypted transport.
- Paired computers keep a 256-bit token and can reconnect without the code. **End session** stops an active connection. To remove all pairings, quit Drift, delete its `settings.json` file (see **Settings** above), and start Drift again.
- The WebSocket server accepts messages only from the active authenticated session, rejects malformed messages, closes on binary frames, caps payloads and times out unanswered challenges.

## Project layout

```
src/
  main/            Electron main process
    index.ts       windows, PiP window, IPC, roles
    host-server.ts WebSocket auth + signalling relay
    discovery.ts   UDP LAN discovery
    network.ts     interface / broadcast helpers
    settings.ts    settings + token store
    input/         Windows hooks/injection, macOS taps/injection, mapping
  preload/         contextBridge API (window.drift, window.driftHost, window.driftPip)
  renderer/        React UI (main window + PiP window), plain CSS
    lib/           browser bridge, demo bridge, WebRTC, host capture, PiP connection
  shared/          types, wire protocol validation, key maps
tests/             Vitest unit + pairing server integration tests
build/             app icon and macOS entitlements
electron-builder.yml
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Build Electron main/preload, start Vite, launch Electron |
| `npm run dev:web` | Browser-only interactive demo on port 3000 |
| `npm run build` | Typecheck, build renderer, bundle Electron main/preload |
| `npm start` | Run the built app with Electron |
| `npm run typecheck` | `tsc --noEmit` for renderer/shared and main/preload |
| `npm test` | Vitest unit tests and host-server integration tests |
| `npm run package:win` | Build a Windows NSIS installer into `release/` |
| `npm run package:mac` | Build macOS DMG/ZIP into `release/` |
| `npm run package` | Build for the current platform |

Installers must be built on their target OS. `.github/workflows/build.yml` runs the type checks, tests and build on Linux, then builds the Windows installer on `windows-latest` and both macOS architectures (`macos-15` arm64, `macos-15-intel` x64). It runs on every push to `main`, on tags that start with `v`, and from **Actions → Build desktop installers → Run workflow**. Download the installers from the **Artifacts** section of the run (`Drift-Windows`, `Drift-macOS-arm64`, `Drift-macOS-x64`). Builds there are unsigned: Windows SmartScreen may warn about the installer, and macOS will ask for confirmation the first time you open the app. Without an Apple Developer ID, macOS can also treat each new macOS build as a new app, so after installing a new build you may need to remove the old Drift entry with the **−** button in System Settings → Privacy & Security and allow the new build again. For distribution, add a code-signing certificate (and Apple notarization).

## Known limits

- Windows and macOS only. Linux runs the UI and tests, but native input capture/injection is disabled there.
- Both computers must be on the same local network segment; there is no relay or port-forwarding support.
- The key maps assume a US/ANSI-style layout. Letter keys map by physical position on macOS and by virtual key on Windows, so unusual layouts can differ for punctuation. When a Mac controls a Windows PC, `⌘` sends the Windows key and `⌃` sends Ctrl. `Fn` and the Mac keypad equals key have no Windows equivalent and are not sent.
- Screen capture records the primary display, not a selected monitor.
- WebRTC media and the native hooks could not be exercised in this Linux development container; the pairing server, protocol, target mapping, shortcut tracker and browser demo were tested there. Real two-machine runs are still required to confirm hooks, permission prompts, firewall behaviour and video quality on your hardware.
