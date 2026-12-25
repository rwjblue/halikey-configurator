# Hardware Bring-Up & Live WebSerial Integration Guide

This document describes what is already wired up to talk to a real **HaliKey Pro** over USB WebSerial, what is currently inferred from the [HaliKey Pro User's Guide](https://halibut-electronics.github.io/HaliKey-Releases/HaliKey%20Pro%20User%20Guide.pdf) (`2026-12-17.0`), and the exact verification steps to replace every assumption with hardware-tested behavior once a physical unit is on the bench.

## Current status: Real vs. Mocked

| Subsystem | Current State | File(s) |
| --- | --- | --- |
| USB WebSerial transport | **Implemented** (`VID 0x2E8A`, `PID 0x10CD` / `0x10CC` filter, 115200 baud, sequential command queue, idle-timeout framing, echo stripping) — verified on HaliKey MIDI, pending Pro verification | [src/lib/transport.ts](../src/lib/transport.ts) |
| Virtual HaliKey transport | **Implemented & tested** — in-browser behavioral simulator speaking the same `/command` interface so Practice Mode can be exercised without hardware | [src/lib/transport.ts](../src/lib/transport.ts), [src/lib/sim/virtual_device.ts](../src/lib/sim/virtual_device.ts) |
| `/dump` parser & emitter | **Implemented from User Guide** — needs golden transcript from unified firmware | [src/lib/cli_protocol.ts](../src/lib/cli_protocol.ts) |
| `/show` parser | **Best-effort regexes** — exact formatting of firmware/hardware/disabled-inputs lines needs verification on unified firmware | [src/lib/cli_protocol.ts](../src/lib/cli_protocol.ts) |
| Settings ranges, defaults & `/map` names | **Implemented from Sections 9 & 10.4** — a few User Guide edge cases need live confirmation (see below) | [src/lib/model.ts](../src/lib/model.ts), [src/data/devices/](../src/data/devices/index.ts) |
| OLED menu & LED simulator | **Behavioral model** built from Sections 4.3–4.5 & 10.4 — needs side-by-side comparison with real OLED screens and timings | [src/lib/sim/virtual_device.ts](../src/lib/sim/virtual_device.ts), [src/lib/panel_svg.ts](../src/lib/panel_svg.ts) |

---

## Step 1: Capture a Live Bench Transcript

Plug a shipping HaliKey Pro into a desktop computer over USB-C and open its serial console (e.g. `screen /dev/cu.usbmodem* 115200` on macOS, `screen /dev/ttyACM0 115200` on Linux, or PuTTY/CoolTerm on Windows).

Record the exact raw output (including prompts, blank lines, and line endings) for each of these commands:

```text
/help
/show
/dump
/map
/msg
```

Also capture:

1. **USB descriptor check:** Confirm Vendor ID (`0x2E8A`), Product ID (`0x10CD` for Pro, `0x10CC` for MIDI/MIDI+), USB product string (`HaliKey Pro-XXXX` / `HaliKey MIDI-XXXX`), and whether multiple CDC interfaces appear.
2. **Initial connect behavior:** Does opening the serial port emit a banner or prompt? Does the device echo typed characters back? Are line endings `\r\n` or `\n`?
3. **Error response format:** Send an intentionally invalid command (e.g. `/wpm 999`, `/map paddle-tip bogus`, `/unknown`) and record the exact error text so `WebSerialTransport.applyCommands()` can detect and surface firmware rejections instead of assuming every command succeeded.

Save the sanitized transcript as a fixture in `tests/` (for example `tests/fixtures/real-device-2026-12-17.txt`) and add parser round-trip tests in [tests/model_and_cli.test.mjs](../tests/model_and_cli.test.mjs).

---

## Step 2: Verify `WebSerialTransport` Framing & Lifecycle

Inspect [src/lib/transport.ts](../src/lib/transport.ts) against the live unit:

1. **VID/PID filter (`USB_VID`, `USB_PID_PRO` in [src/lib/model.ts](../src/lib/model.ts)):**
   - Verify the default `navigator.serial.requestPort({ filters: [...] })` picker shows the HaliKey Pro without needing *"Show all serial ports"*.
2. **Response framing (`idleMs` / `maxWaitMs`):**
   - Currently `sendCommand()` waits for output to go quiet for `180 ms` (`220–240 ms` for `/show` and `/dump`).
   - If the firmware prints a deterministic prompt (e.g. `> `) at the end of every command response, switch `sendCommand()` to resolve immediately on prompt receipt (keeping `idleMs` as a fallback). That makes multi-command writes significantly faster and more reliable.
3. **Error detection during `applyCommands()`:**
   - Check each command's response for the firmware's error prefix/pattern and halt or flag failed commands during "Write to HaliKey Pro" before sending `/save`.
4. **`/reboot` and `/wipe` USB re-enumeration:**
   - Verify whether `/reboot` and `/wipe` drop the USB CDC port immediately.
   - Update `btn-device-reboot` and `btn-device-wipe` in [src/lib/ui/configurator.ts](../src/lib/ui/configurator.ts) so a disconnect triggered by `/reboot` or `/wipe` shows a friendly *"HaliKey is rebooting — reconnect once it finishes starting up"* message rather than an unexpected disconnect error.
5. **Read-back verification after write:**
   - Confirm that writing a diff (including simultaneous `wpmmin` + `wpmmax` changes, Farnsworth `/wpm [char] [word]`, `/weights`, `/map`, and `/msg 1 ""` clearing) results in zero remaining diff on the automatic `/dump` read-back.

---

## Step 3: Resolve User Guide Ambiguities Against Live Firmware

Verify each of these items on real hardware and update [src/lib/model.ts](../src/lib/model.ts), [src/lib/cli_protocol.ts](../src/lib/cli_protocol.ts), and [src/lib/sim/virtual_device.ts](../src/lib/sim/virtual_device.ts) to match:

1. **`paddle-sleeve` factory default:**
   - User Guide Section 9 (p. 19) lists `paddle-sleeve` default as `none`; Section 10.8 (p. 26) lists `PTT`. Update `DIGITAL_INPUTS` in `src/lib/model.ts` to match actual firmware `/map defaults`.
2. **`/map` input & action identifiers:**
   - Confirm exact spelling of all 14 inputs (`button-1`..`4`, `paddle-tip/ring/sleeve`, `ptt-tip/ring/sleeve`, `ohis-ptt`, `usb-knob`, `morse-knob`, `speed-knob`) and all actions (`left-paddle`, `right-paddle`, `straight-key`, `ptt`, `msg1`..`msg4`, `none`, `usb-volume`, `morse-volume`, `speed`).
3. **`/weights` numeric format & bounds:**
   - Confirm whether `/weights` accepts integers only or floating-point values (e.g. `3.2`), and verify min/max bounds for `dah`, `charSpace`, and `wordSpace`.
4. **Farnsworth `/wpm [char] [word]` behavior:**
   - Confirm how `/dump` outputs standard vs. Farnsworth speeds, whether `word` has a lower bound of `5`, and how `word > char` is handled.
5. **`/msg` limits & quoting:**
   - Confirm max message length per slot, supported punctuation/prosigns, whether `/dump` includes empty message slots as `/msg N ""`, and whether spaces/quotes are preserved.
6. **`/dump` completeness:**
   - Confirm whether `/dump` outputs `/map` lines, `/msg` lines, and whether `/id` is intentionally excluded (so restoring a backup onto a replacement unit doesn't accidentally clone an ID).
7. **Boot-disabled inputs in `/show`:**
   - Boot with a TRS plug in Paddles (with `paddle-sleeve` mapped to `ptt`) and capture the exact `/show` line so `parseShowText()` extracts `disabledInputs` reliably.

---

## Step 4: Calibrate the Behavioral Simulator to Hardware

Once real hardware is running beside the browser:

- **OLED screens:** Compare the real 128×32 OLED layout during boot (first 5s), idle, scrolling message playback, `Inputs disabled:` warning (first 60s), and each level of the `Hold 1+4` menu (`Keyer`, `Audio`, `PTT`, `Device`). Adjust [src/lib/panel_svg.ts](../src/lib/panel_svg.ts) and `getOledState()` in [src/lib/sim/virtual_device.ts](../src/lib/sim/virtual_device.ts).
- **Menu step sizes:** Verify the increment/decrement steps in the OLED menu for `Tone`, `Lead`, `Hang`, `Brightness`, and `Menu timeout` (`MENU_TREE` in `src/lib/sim/virtual_device.ts`).
- **LED behavior:** Confirm exact `Tx` RGB mixing, startup R→G→B timing, `/save` purple pulse duration, and `Msgs 1–4` flash durations.
- **Real hardware WebMIDI test:** Connect a physical HaliKey Pro to the browser and verify its MoMIDI Notes `20`/`21`/`30`/`31` in the Simulator's **Connect USB MIDI Key** path.

---

## Future Extension: MoMIDI SysEx (`0x02`) Config Transport

`NetKeyer/MoMIDI-Spec` v0.1 assigned Halibut Electronics SysEx Manufacturer ID `0x02`. Because iOS/iPadOS browsers and apps cannot access USB CDC serial ports, if HaliKey Pro firmware adds a SysEx configuration protocol in the future:

- Implement a `WebMidiSysExTransport` subclassing `BaseTransport` in [src/lib/transport.ts](../src/lib/transport.ts).
- Expose `sendCommand()` / `readDeviceState()` over `MIDIAccess` (`sysex: true`) using `0xF0 0x02 <product_id> ... 0xF7`.
- The Configurator UI, preset model, diff engine, and validation code require **zero changes** because all device I/O flows through the `BaseTransport` interface.
