# HaliKey Web Configurator & Simulator (Pro · MIDI+ · MIDI)

> **Unofficial community project by Rob (N1RWJ / `rwjblue`).** Not affiliated with or endorsed by Halibut Electronics. Built from the public HaliKey Pro & HaliKey User's Guides as an open-source prototype; live USB Serial is pending bench verification on shipping hardware.

A zero-build, static web configurator, preset manager, and interactive hardware simulator for the configurable Halibut Electronics HaliKey lineup:

- **[HaliKey Pro](https://electronics.halibut.com/product/halikey-pro/)** (`?device=pro`) — RP2350 · hardware iambic keyer, ~2 ms sidetone, USB/Morse audio mixer, OLED menu, 4 message buttons, 3 rotary knobs, 11 remappable inputs
- **[HaliKey MIDI+](https://electronics.halibut.com/product/halikey/)** (`?device=midi-plus`) — RP2040 · 3-input 3.5 mm TRRS jack with CTIA headset splitter support, 4 stored CW messages, single RGB Status LED, boot-time TRS Sleeve short detection
- **[HaliKey MIDI](https://electronics.halibut.com/product/halikey/)** (`?device=midi`) — RP2040 · 2-input 3.5 mm TRS jack, `/ptttip` parallel PTT switch support, 4 stored CW messages, single RGB Status LED
- **[HaliKey Serial / v1](https://electronics.halibut.com/product/halikey/)** (`?device=serial`) — FTDI hardware flow-control adapter (no firmware/CLI) · dedicated pinout, parallel PTT wiring, software setup reference, and live `CTS` / `DSR` / `DCD` signal visualizer

Deep-link any device (and optionally the Simulator tab) directly via query parameters, e.g. `?device=pro`, `?device=midi-plus`, `?device=midi`, `?device=serial`, or `?device=midi-plus#simulator` (`?view=simulator` is also supported).

## Key features

- **Adaptive multi-device UI:** Switch seamlessly between HaliKey Pro, HaliKey MIDI+, and HaliKey MIDI offline, or plug in any unit over USB WebSerial (`VID 0x2E8A`, `PID 0x10CD` Pro / `0x10CC` MIDI) to auto-detect both hardware model and firmware release.
- **Versioned firmware release artifacts:** Pulls per-release `schema.json` definitions from the Halibut Electronics release tree (`releases/index.json` + `releases/<version>/schema.json`) so older and newer firmware versions get accurate controls, ranges, and defaults — with bundled offline fallback and detection for pre-rewrite legacy HaliKey MIDI firmware.
- **Offline-first presets & `/dump` scripts:** Plan input/knob mappings, keyer/message timing, sidetone, PTT break-in, and CW messages without hardware attached. Save presets locally in your browser, share portable JSON (`halikey-preset-v1`, backward-compatible with `halikey-pro-preset-v1`), or export/import native `/dump` scripts.
- **Interactive hardware simulator:** Test-drive HaliKey Pro (3-view enclosure, live OLED & `Hold 1+4` menu, 5 RGB LEDs, WebAudio sidetone + RX mix, iambic keyer) and HaliKey MIDI+ / MIDI (compact dongle visual, RGB Status LED, `/ptttip`, `/sendmsg 1–4`, TRS boot-short lab, and live MoMIDI Note 20/21/30/31 monitor) right in your browser.
- **Zero build step:** Plain HTML, CSS, and standard ES modules — drop the folder onto any static web host (such as `static.electronics.halibut.com` or GitHub Pages).

## Requirements

- Any modern browser for offline configuration and the simulator.
- **Chrome or Edge** (desktop) for live USB WebSerial connection to hardware (Firefox and Safari do not implement WebSerial).
- Optional local dev tooling: `mise` (pins Node for local dev server and `node --test`).

## Quick start

Serve the repo root over HTTP (required for ES modules):

```sh
mise run serve
# or: node scripts/serve.mjs
```

Then open <http://127.0.0.1:4173/>.

Run lint and unit tests:

```sh
mise run check
# or: node --test tests/*.test.mjs
```

## Protocol reference & integration docs

- Commands, ranges, defaults, pinouts, and menu hierarchy follow the [HaliKey Pro User's Guide](https://halibut-electronics.github.io/HaliKey-Firmware/HaliKey%20Pro%20User%20Guide.pdf) and the [HaliKey User's Guide (MIDI / MIDI+)](https://halibut-electronics.github.io/HaliKey-Firmware/HaliKey%20User%20Guide.pdf) (unified firmware `2026-12-17.0`).
- [Versioned Firmware Release Artifacts Specification](docs/RELEASE_ARTIFACTS.md) — `releases/index.json`, per-version `schema.json` layout, and optional future WASM simulator contract (`sim_hal.h`).
- [Hardware Bring-Up & Live WebSerial Integration Guide](docs/HARDWARE_INTEGRATION.md) — what is real vs. mocked today, how to capture bench transcripts, and how to verify live hardware I/O.
- [Halibut Electronics Site Integration & Deployment Guide](docs/SITE_INTEGRATION.md) — how to host on `static.electronics.halibut.com` or GitHub Pages, embed/link from `electronics.halibut.com`, and swap production branding & firmware links.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).
