# Changelog

This site deploys continuously from `main` without versioned releases. Notable user-facing changes are recorded below by date (newest first).

## 2026-12-21

### Added

- Offline-first HaliKey Pro configurator with Halibut Electronics styling (Sun / Monitor / Moon theme switcher), interactive top/front/back v3.0 enclosure diagram, and dynamic 3.5mm TRRS / CTIA headset splitter wiring guide.
- Portable JSON preset workflow (`halikey-pro-preset-v1`) with partial include/leave-alone support, 6 built-in starter presets, local browser storage, and native `/dump` command script import/export.
- WebSerial device transport (`VID 0x2E8A`, `PID 0x10CD`) with `/show` + `/dump` read-back, diff review, selective write with error detection that stops before `/save`, graceful `/reboot` and `/wipe` disconnect handling, one-click `Copy bench transcript`, live serial console, and an in-browser Virtual HaliKey Pro transport.
- Interactive HaliKey Pro hardware simulator with simulated OLED display and `Hold 1+4` configuration menu, RGB Status (`Tx`) and Message LEDs, Iambic A/B/Straight/Software keyer, WebAudio sidetone and RX mixer, keyboard/pointer/WebMIDI paddle inputs, boot-time TRS/TS plug short lab, and live MoMIDI event monitor.
- Unofficial community prototype badge, notice banner, and `window.HALIKEY_CONFIG_BRANDING` override hook for official adoption, plus Open Graph / Twitter preview card (`assets/og-card.png`) and SVG favicon.
- Hardware bring-up guide ([docs/HARDWARE_INTEGRATION.md](docs/HARDWARE_INTEGRATION.md)) and Halibut Electronics site integration guide ([docs/SITE_INTEGRATION.md](docs/SITE_INTEGRATION.md)), plus zero-dependency Node unit tests (`node --test`), local dev server (`scripts/serve.mjs`), and GitHub Actions CI + Pages deployment.
