# Changelog

This site deploys continuously from `main` without versioned releases. Notable user-facing changes are recorded below by date (newest first).

## 2026-12-24

### Added

- Automatic **zero-edit repository transfer & official branding detection** (`src/lib/site_config.ts`, `.github/workflows/pages.yml`): transferring or deploying under `Halibut-Electronics` (or serving from `*.halibut.com` / `halibut-electronics.github.io`) automatically derives `ASTRO_BASE`, canonical/OG URLs, and GitHub repo links from `actions/configure-pages` + `github.repository`, and switches off the `Unofficial · N1RWJ` badge and disclaimer banner with zero flash.
- Model-agnostic **HaliKey Launchpad** landing page (`/`): connects and auto-detects any plugged-in HaliKey over USB (including 1-click **Reconnect** for previously authorized ports), offers a conditional **Jump back into a saved preset** shelf for returning operators, displays 4 visual hardware cards (`Pro`, `MIDI+`, `MIDI`, `Serial`), and supports global drag-and-drop for `.json` presets and `.dump.txt` files plus `?release=` and `?action=flash` deep links.
- Sticky bottom **Save / Apply Diff bar** that stays reachable as you scroll through settings, a **Partial-preset checkboxes** toggle (hidden by default so normal editing stays clutter-free), a compact `← All Models` workspace context bar, and a dismissible `Unofficial Prototype` banner.
- Built-in **HaliKey Firmware Updater** ([src/flasher.js](src/flasher.js)) right inside the configurator: enters BOOTSEL mode via `/bootsel` (2026-12-21.0+) or 1200-bps touch (older/Original MIDI firmware), verifies `INFO_UF2.TXT` on `RPI-RP2` / `RP2350`, validates UF2 magic, chip family IDs, and the live `/flasher/current.json` SHA-256 digest before flashing `firmware-current.uf2` from `Halibut-Electronics/HaliKey-Releases`.
- Animated **Live Dual-Lever Iambic Morse Paddle & PTT Visualizer** in the Simulator (top-down machined base, knurled brass contact thumbscrews, center post, and clickable animated blades responding in real time to physical USB MIDI HaliKeys via WebMIDI, keyboard keys, and pointer pads, with WebMIDI hot-plug support).
- Model-agnostic **Simulator entry chooser** (shown until a model is picked or connected) plus automatic Simulator model matching from connected WebMIDI HaliKey devices (`inferDeviceFromMidiName`).

### Fixed

- Calibrated `/weights` bounds (`dah: 1.5–6`, `charSpace: 1–15`, `wordSpace: 2–30`), CW message length limit (`111` chars with live counter), `/status` parser (`parseStatusText`), and golden bench fixtures + error-detection tests from live `2026-12-21.0` HaliKey MIDI hardware.
- Eliminated reload flashes (FOUT / pre-hydration layout jumps): removed Google Fonts (`Raleway` / `JetBrains Mono`) in favor of native system sans/monospace font stacks, and added pre-paint `<head>` guards so dismissed `Unofficial Prototype` banners and deep-linked views (`?device=...`, `#simulator`) never flash the Launchpad or banner before JavaScript boots.
- Added `/debug` (`Debug Logging`) support across Pro, MIDI+, and MIDI (configurator, `/dump` parser/emitter, and simulator), enabled Farnsworth `wordWpm` (`/wpm <char> <word>`) on HaliKey MIDI and MIDI+, and taught `/show` parsing to extract `Serial number: XXXX` (matching real `2026-12-21.0` HaliKey MIDI hardware bench output with zero parser warnings).
- Streamlined the built-in **Firmware Updater** into a 2-step wizard with **live USB reboot detection & automatic reconnect**: once you enter BOOTSEL or start downloading/flashing, a live status banner watches `navigator.serial` for your HaliKey to restart, automatically reconnects to read `/show` and confirm the new firmware version (with a **Done — Open Configurator** button), and offers a manual **Already rebooted? Reconnect…** fallback if the USB PID changed across a major firmware upgrade. In Chrome/Edge, Step 2 combines drive pick + write into a single **Pick `RPI-RP2` / `RP2350` & Flash…** button; in Brave default / Safari / Firefox, Step 2 gives a direct **Download `firmware-current.uf2`** link with SHA-256 verification status.
- Fixed the Simulator **MoMIDI Output Monitor** freezing after 80 events once the ring buffer hit its cap (`midiEventSeq` monotonic counter across `VirtualHaliKeyPro` and `WasmHaliKeyDevice`) and upgraded it with color-coded `ON`/`OFF` rows, sequence numbers, **Pause / Resume**, **Copy**, event counter, sticky auto-scroll with **Jump to latest ↓**, and a 250-event buffer.
- Fixed silent clobber of loaded saved/imported/starter presets when connecting a USB HaliKey (now tracks `draftOrigin` and prompts to Compare & Apply instead of overwriting).
- Fixed destructive model switching (unsaved drafts are now preserved per device in memory when switching between Pro, MIDI+, and MIDI).
- Fixed ambiguous `/dump` paste/imports (containing only shared commands like `/wpm` or `/msg`) mistakenly jumping to HaliKey Pro; auto-switching now requires an explicit model-identifying command (`inferredConfidence: "explicit"`).
- Defined missing `--info-bg` and `--panel-bg` CSS theme tokens for both light and dark modes, and forwarded the `Show all serial ports` option to standalone BOOTSEL entry.
- Updated all Halibut Electronics firmware, flasher, release-tree, and User Guide URLs from `HaliKey-Firmware` to `HaliKey-Releases` (`2026-12-21.0`), fixing the broken Flasher link.
- Fixed USB connection label showing `HaliKey Pro USB (0x2E8A:0x10CD)` when connected to a physical **HaliKey MIDI** (which shares PID `0x10CD`): the transport label now updates accurately from `/show` detection.
- Replaced "Legacy MIDI" terminology with Smitty's "Original HaliKey MIDI Firmware" phrasing, cleaned up the detection banner layout with an inline **Update Firmware…** button, and hid `/sendmsg 1–4` in the Simulator when Original MIDI firmware is active.

### Changed

- Simplified the Launchpad and Simulator entry pickers from 4 cards to the 3 HaliKey product families (**HaliKey Pro**, **HaliKey MIDI**, and **HaliKey Serial**); **HaliKey MIDI+** (the 2027+ 3-input TRRS hardware revision of HaliKey MIDI) remains 1 click away inside the workspace/simulator switcher, via `?device=midi-plus`, and via USB auto-detection.
- Refactored the site to a **static Astro + modular TypeScript** architecture (`output: 'static'` → `dist/`): split the 1,360-line monolithic `index.html` into reusable Astro components (`src/components/*.astro`), extracted canonical per-device metadata into `src/data/devices/*.json` (`pro.json`, `midi-plus.json`, `midi.json`, `serial.json`) with standalone reusable SVGs in `src/assets/devices/*.svg`, and kept History API navigation (`pushState` / `popstate`) inside a single app shell so active WebSerial, WebMIDI, and WebAudio connections survive view switches and browser Back/Forward.
- Standardized user presets on **native HaliKey `/dump` text** (with optional `# Name:` / `# Device:` / `# Description:` comments): replaced the custom JSON export/copy/import buttons with **Copy `/dump`**, **Export `/dump` (.txt)**, and **Import `/dump`…** (both paste and `.txt` file load), and switched browser-local preset storage to native `/dump` text (while preserving transparent read compatibility for legacy JSON presets).
- Unified no-hardware exploration under the **Interactive Simulator** (removing `Try Demo Mode` from beside `Connect over USB…`) and relabeled Simulator-backed configurator sessions as **Practice Mode (Simulated HaliKey)** with clear **Exit Practice** and **Connect Real USB HaliKey…** controls.
- Namespaced browser-saved presets per model with delete confirmation and kept **Connect a USB HaliKey…** reachable even while viewing the HaliKey Serial reference page.
- Renamed repository and GitHub Pages URL from `halikey-pro-configurator` to `halikey-configurator` (`https://rwjblue.github.io/halikey-configurator/`) to reflect full HaliKey family support (Pro, MIDI+, MIDI, and Serial).

## 2026-12-21

### Added

- **Multi-device support & direct deep-link query params (`?device=pro`, `?device=midi-plus`, `?device=midi`, `?device=serial`):**
  - Top model & firmware release bar to switch between **HaliKey Pro**, **HaliKey MIDI+**, **HaliKey MIDI**, and **HaliKey Serial** offline (automatically syncing `?device=<id>` in the URL), or auto-detect firmware devices over USB WebSerial (`VID 0x2E8A`, `PID 0x10CD` Pro and `PID 0x10CC` MIDI/MIDI+).
  - Dedicated **HaliKey Serial / v1** view (`?device=serial`) featuring the half-black / half-blue hardware SVG visual, 3.5 mm TRS (`Tip → CTS`, `Ring → DSR & DCD`) + parallel PTT wiring diagram, Known Supported Software quick-setup table, and live RS-232 `CTS` / `DSR` / `DCD` signal tester in the Simulator tab.
  - Distinct interactive SVG hardware visuals for HaliKey MIDI+ and HaliKey MIDI (compact black dongle with sky-blue silkscreen, USB-C, 3.5 mm TRRS/TRS socket, and live RGB Status LED) alongside the 3-view HaliKey Pro v3.0 enclosure.
  - Adaptive configurator sections, wiring guides (TRRS + CTIA splitter for MIDI+, 3.5 mm TRS + live `/ptttip` status for original MIDI), device-scoped `/dump` diffs, `/ptttip` support, MIDI-specific labels & defaults (`ledbrightness` 100% on MIDI/MIDI+), and starter presets for all three devices (`halikey-preset-v1` schema, backward-compatible with `halikey-pro-preset-v1`).
  - Adaptive interactive simulator for HaliKey MIDI+ and HaliKey MIDI with `/sendmsg 1–4` triggers, TRS boot-short testing (MIDI+), `/ptttip` dual-note simulation (MIDI), and optional simulated software CW sidetone.
- **Versioned firmware release artifacts (`ReleaseRegistry`):**
  - Loads `releases/index.json` and per-version `releases/<version>/schema.json` from the Halibut Electronics release tree based on the connected device's firmware version, with clean offline/bundled fallback and update-available notices.
  - Detects pre-rewrite legacy HaliKey MIDI firmware (`Built: ... Hash: ...`), displays read-only legacy flags, and links to the unified HaliKey Firmware Flasher.
  - Complete release-tree & simulator bridge spec ([docs/RELEASE_ARTIFACTS.md](docs/RELEASE_ARTIFACTS.md)) covering `index.json`, `schema.json` (with `settingOverrides` and canonical table), drop-in `sim_hal.h` / `sim_hal.c` ABI v1 + Emscripten build command, `?releaseBaseUrl=` local testing override, and browser WASM adapter ([src/sim/wasm_adapter.js](src/sim/wasm_adapter.js)).
- Initial HaliKey Pro configurator & simulator release: Halibut Electronics styling (Sun / Monitor / Moon theme switcher), WebSerial transport with diff review and bench transcript export, `Unofficial · N1RWJ` branding override hook, Open Graph preview card (`assets/og-card.png`), zero-dependency Node test suite, `mise` tasks, and GitHub Actions CI + Pages deployment.
