# Changelog

This site deploys continuously from `main` without versioned releases. Notable user-facing changes are recorded below by date (newest first).

## 2026-12-24

### Added

- Built-in **HaliKey Firmware Updater** ([src/flasher.js](src/flasher.js)) right inside the configurator: enters BOOTSEL mode via `/bootsel` (2026-12-21.0+) or 1200-bps touch (older/Original MIDI firmware), verifies `INFO_UF2.TXT` on `RPI-RP2` / `RP2350`, validates UF2 magic and chip family IDs, and fetches/flashes `firmware-current.uf2` directly from `Halibut-Electronics/HaliKey-Releases`.
- Animated **Live Dual-Lever Paddle & PTT Contact Visualizer** in the Simulator (responds in real time to physical USB MIDI HaliKeys via WebMIDI, keyboard keys, and pointer pads, with WebMIDI hot-plug support).

### Fixed

- Updated all Halibut Electronics firmware, flasher, release-tree, and User Guide URLs from `HaliKey-Firmware` to `HaliKey-Releases` (`2026-12-21.0`), fixing the broken Flasher link.
- Fixed USB connection label showing `HaliKey Pro USB (0x2E8A:0x10CD)` when connected to a physical **HaliKey MIDI** (which shares PID `0x10CD`): the transport label now updates accurately from `/show` detection.
- Replaced "Legacy MIDI" terminology with Smitty's "Original HaliKey MIDI Firmware" phrasing, cleaned up the detection banner layout with an inline **Update Firmware…** button, and hid `/sendmsg 1–4` in the Simulator when Original MIDI firmware is active.

### Changed

- Redesigned the Configurator top experience to be connection-first: **Connect over USB…** (with automatic model & firmware detection) leads cleanly, while the offline model switcher & firmware selector tuck into a compact secondary strip that auto-hides once real USB hardware is connected.
- Reframed "Virtual HaliKey" as **Try Demo Mode** (`Demo Mode · <Model>`, clear in-browser simulation banner, **Exit Demo** button, and **Simulated HaliKey** labels) so first-time hardware owners immediately know it's an optional sandbox.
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
