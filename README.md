# HaliKey Web Configurator & Simulator (Pro · MIDI+ · MIDI · Serial)

> **Unofficial community project by Rob (N1RWJ / `rwjblue`).** Not affiliated with or endorsed by Halibut Electronics. Built from the public HaliKey Pro & HaliKey User's Guides as an open-source prototype; live USB Serial is pending full bench verification on shipping Pro hardware.

A static web configurator, native `/dump` preset manager, built-in UF2 firmware updater, and interactive hardware simulator for the Halibut Electronics HaliKey lineup:

- **[HaliKey Pro](https://electronics.halibut.com/product/halikey-pro/)** (`?device=pro`) — RP2350 · hardware iambic keyer, ~2 ms sidetone, USB/Morse audio mixer, OLED menu, 4 message buttons, 3 rotary knobs, 11 remappable inputs
- **[HaliKey MIDI+](https://electronics.halibut.com/product/halikey/)** (`?device=midi-plus`) — RP2040 · 3-input 3.5 mm TRRS jack with CTIA headset splitter support, 4 stored CW messages, single RGB Status LED, boot-time TRS Sleeve short detection
- **[HaliKey MIDI](https://electronics.halibut.com/product/halikey/)** (`?device=midi`) — RP2040 · 2-input 3.5 mm TRS jack, `/ptttip` parallel PTT switch support, 4 stored CW messages, single RGB Status LED
- **[HaliKey Serial / v1](https://electronics.halibut.com/product/halikey/)** (`?device=serial`) — FTDI hardware flow-control adapter (no firmware/CLI) · dedicated pinout, parallel PTT wiring, software setup reference, and simulated `CTS` / `DSR` / `DCD` signal visualizer

Deep-link any device (and optionally the Simulator tab, firmware release, or Firmware Updater) via query parameters, e.g. `?device=pro`, `?device=midi-plus`, `?device=midi`, `?device=serial`, `?device=midi-plus#simulator`, or `?action=flash`.

## Key features

- **Model-agnostic Launchpad & USB auto-detect:** Plug in any HaliKey over USB-C WebSerial (`VID 0x2E8A`, `PID 0x10CD` / `0x10CC`) to auto-detect both hardware model and firmware release, or pick a unit visually to plan offline.
- **Native `/dump` presets:** Save presets locally in your browser as native HaliKey `/dump` text (with optional `# Name:` / `# Device:` / `# Description:` comments), copy clean `/` commands straight to any serial terminal, or import/export `.txt` `/dump` scripts (with drag-and-drop anywhere on the page).
- **Built-in UF2 Firmware Updater:** Reboots connected hardware into BOOTSEL via `/bootsel` (2026-12-21.0+) or 1200-bps touch, verifies `INFO_UF2.TXT` on `RPI-RP2` / `RP2350`, validates UF2 magic, chip families, and `/flasher/current.json` SHA-256 checksums, and writes `firmware-current.uf2` directly from `Halibut-Electronics/HaliKey-Releases`.
- **Versioned firmware release artifacts:** Pulls `/flasher/current.json` and optional per-release `releases/<version>/schema.json` definitions from `HaliKey-Releases`, falling back cleanly to bundled schemas offline and detecting Original pre-rewrite HaliKey MIDI firmware.
- **Interactive hardware simulator:** Model-agnostic chooser with WebMIDI auto-match (`inferDeviceFromMidiName`), animated top-down dual-lever iambic Morse paddle, color-coded MoMIDI Output Monitor (Pause/Copy/Clear), and live Practice Mode syncing back to the Configurator.
- **Static Astro + modular TypeScript architecture:** Canonical per-device metadata in `src/data/devices/*.json` with standalone SVGs in `src/assets/devices/*.svg`, building to plain static HTML/CSS/JS in `dist/` with History API routing that preserves active WebSerial, WebMIDI, and WebAudio connections across views.

## Requirements

- Any modern browser for offline configuration and the simulator.
- **Chrome or Edge** (desktop) for live USB WebSerial, WebMIDI, and the built-in UF2 Firmware Updater.
- Local dev tooling: `mise` (pins Node 26 for Astro, `astro check`, and `node --test`).

## Quick start

```sh
npm install
mise run serve
```

Then open <http://127.0.0.1:4173/>.

Run type checks, unit tests, and production build:

```sh
mise run check
# or individually:
#   mise run lint   (astro check)
#   mise run test   (node --test tests/*.test.ts)
#   mise run build  (astro build -> dist/)
#   mise run stage  (ASTRO_BASE=/halikey-configurator -> _site/)
```

## Protocol reference & integration docs

- Commands, ranges, defaults, pinouts, and menu hierarchy follow the [HaliKey Pro User's Guide](https://halibut-electronics.github.io/HaliKey-Releases/HaliKey%20Pro%20User%20Guide.pdf) and the [HaliKey User's Guide (MIDI / MIDI+)](https://halibut-electronics.github.io/HaliKey-Releases/HaliKey%20User%20Guide.pdf) (unified firmware `2026-12-21.0`).
- [Versioned Firmware Release Artifacts Specification](docs/RELEASE_ARTIFACTS.md) — `releases/index.json`, per-version `schema.json` layout, and optional future WASM simulator contract (`sim_hal.h`).
- [Hardware Bring-Up & Live WebSerial Integration Guide](docs/HARDWARE_INTEGRATION.md) — what is real vs. simulated today, how to capture bench transcripts, and how to verify live hardware I/O.
- [Halibut Electronics Site Integration & Deployment Guide](docs/SITE_INTEGRATION.md) — how to host on `static.electronics.halibut.com` or GitHub Pages, embed/link from `electronics.halibut.com`, and swap production branding & firmware links.

## License

MIT — see [LICENSE](LICENSE).

## Changelog

See [CHANGELOG.md](CHANGELOG.md).
