# HaliKey Pro Web Configurator & Simulator

> **Unofficial community project by Rob (N1RWJ / `rwjblue`).** Not affiliated with or endorsed by Halibut Electronics. Built from the public HaliKey Pro User's Guide as an open-source prototype; live USB Serial is pending bench verification on shipping hardware.

A zero-build, static web configurator, preset manager, and interactive hardware simulator for the [Halibut Electronics HaliKey Pro](https://electronics.halibut.com/product/halikey-pro/).

- **Offline-first configurator & presets:** Plan input/knob mappings, keyer timing, sidetone, PTT break-in, CW messages, and device settings without a unit attached. Save presets in your browser, share them as portable JSON (`halikey-pro-preset-v1`), or export/import native `/dump` command scripts.
- **USB WebSerial integration:** Connect directly to a HaliKey Pro (VID `0x2E8A` / PID `0x10CD`) in Chrome or Edge to read `/dump` and `/show`, compare pending changes, write only changed commands, trigger `/save`, preview messages with `/playmsg`, or use the built-in serial console.
- **Interactive hardware simulator:** Try the HaliKey Pro right in the browser — interactive top/front/back enclosure, simulated OLED display and `Hold 1+4` menu tree, RGB `Tx` and `Msgs 1–4` LEDs, real WebAudio sidetone mixed with simulated RX audio (`usb` vs `all` knob modes), Iambic A/B/Straight/Software keyer, keyboard/pointer/WebMIDI paddle input, plug-type boot-short detection, and a live MoMIDI event monitor.
- **Zero build step:** Plain HTML, CSS, and standard ES modules — drop the folder onto any static web host (such as `static.electronics.halibut.com` or GitHub Pages).

## Requirements

- Any modern browser for offline configuration and the simulator.
- **Chrome or Edge** (desktop) for live USB WebSerial connection to hardware (Firefox and Safari do not implement WebSerial).
- Optional local dev tooling: `mise` (pins Node for `node --test`) and Python 3 for a local static file server.

## Quick start

Serve the repo root over HTTP (required for ES modules):

```sh
mise run serve
# or: python3 -m http.server 4173 --bind 127.0.0.1
```

Then open <http://127.0.0.1:4173/>.

Run the test suite:

```sh
mise run test
# or: node --test tests/*.test.mjs
```

## Protocol reference & integration docs

- Commands, ranges, defaults, pinouts, and menu hierarchy follow the [HaliKey Pro User's Guide](https://halibut-electronics.github.io/HaliKey-Firmware/HaliKey%20Pro%20User%20Guide.pdf) (firmware `2026-12-17.0`).
- [Hardware Bring-Up & Live WebSerial Integration Guide](docs/HARDWARE_INTEGRATION.md) — what is real vs. mocked today, how to capture bench transcripts, and how to verify live hardware I/O.
- [Halibut Electronics Site Integration & Deployment Guide](docs/SITE_INTEGRATION.md) — how to host on `static.electronics.halibut.com` or GitHub Pages, embed/link from `electronics.halibut.com`, and swap production branding & firmware links.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).
