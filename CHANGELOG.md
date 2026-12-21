# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Offline-first HaliKey Pro configurator with Halibut Electronics styling (light and dark mode), interactive top/front/back enclosure diagram, and dynamic 3.5mm TRRS / CTIA headset splitter wiring guide.
- Portable JSON preset workflow (`halikey-pro-preset-v1`) with partial include/leave-alone support, built-in starter presets, local browser storage, and native `/dump` command script import/export.
- WebSerial device transport (`VID 0x2E8A`, `PID 0x10CD`) with read-back, diff review, selective write, immediate `/save`, live serial console, and an in-browser Virtual HaliKey Pro transport for hardware-free testing.
- Interactive HaliKey Pro hardware simulator with simulated OLED display and `Hold 1+4` configuration menu, RGB Status (`Tx`) and Message LEDs, Iambic A/B/Straight/Software keyer, WebAudio sidetone and RX mixer, keyboard/pointer/WebMIDI paddle inputs, boot-time TRS/TS plug detection, and a live MoMIDI event monitor.
- Hardware bring-up guide (`docs/HARDWARE_INTEGRATION.md`) and Halibut Electronics site integration & deployment guide (`docs/SITE_INTEGRATION.md`).
