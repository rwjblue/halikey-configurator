# Versioned Firmware Release Artifacts Specification

Not every operator is running the newest HaliKey firmware. To keep the web configurator and simulator 100% accurate across historical and future releases — for **HaliKey Pro**, **HaliKey MIDI+**, and **HaliKey MIDI** — the configurator reads versioned artifacts from a static release tree whenever it connects to a device.

## How the Configurator Uses the Release Tree

1. On page load, `ReleaseRegistry` (`src/release_registry.js`) fetches:
   - `<releaseBaseUrl>/index.json` (default: `https://halibut-electronics.github.io/HaliKey-Firmware/releases/index.json`)
   - Fallback: `<flasherBaseUrl>/built.js` to discover the current latest release string.
2. When a user connects a HaliKey over USB WebSerial:
   - The configurator sends `/show` and parses both the **device model** (`pro` | `midi-plus` | `midi`) and the **firmware version** (e.g., `2026-12-17.0`).
   - It fetches `<releaseBaseUrl>/<version>/schema.json` and dynamically configures the UI controls, valid ranges, default overrides, and mappable inputs to match that exact firmware version.
   - If the connected firmware is older than `index.json`'s `latest`, the configurator displays an informational **Firmware update available** banner pointing to the unified Firmware Flasher while still letting the user safely configure their current firmware.
   - If the unit is running the pre-rewrite legacy HaliKey MIDI firmware (`Built: ... Hash: ...`), the configurator detects it cleanly, displays the detected flags, disables unsupported `/dump` writes, and links to the Firmware Flasher.
   - If offline or if `<version>/schema.json` is not yet published, the configurator falls back cleanly to its bundled `2026-12-17.0` schema and marks the provenance badge as `Bundled` or `Fallback`.

## Proposed Directory Layout in `HaliKey-Firmware`

```text
HaliKey-Firmware/
├── flasher/
│   ├── firmware-current.uf2
│   └── built.js
└── releases/
    ├── index.json
    ├── 2026-12-17.0/
    │   ├── firmware.uf2          # optional historical UF2
    │   ├── schema.json           # required for version-accurate configurator UI
    │   ├── halikey-sim.wasm      # optional: Emscripten-compiled firmware core
    │   └── halikey-sim.js        # optional: Emscripten JS loader glue
    └── 2027-02-01.0/
        ├── firmware.uf2
        ├── schema.json
        ├── halikey-sim.wasm
        └── halikey-sim.js
```

> **Tip:** You can override the release tree URL at runtime via `window.HALIKEY_CONFIG_BRANDING = { releaseBaseUrl: "https://..." }` (for example when staging a preview branch or hosting on `static.electronics.halibut.com`).

## 1. `releases/index.json`

```json
{
  "schema": "halikey-release-index-v1",
  "latest": "2026-12-17.0",
  "releases": [
    {
      "version": "2026-12-17.0",
      "label": "2026-12-17.0 (Unified Pro + MIDI/MIDI+)",
      "date": "2026-12-17",
      "notes": "Unified HaliKey firmware covering Pro, MIDI+, and MIDI.",
      "artifacts": {
        "schema": "2026-12-17.0/schema.json",
        "uf2": "../flasher/firmware-current.uf2",
        "wasm": null
      }
    }
  ]
}
```

## 2. `releases/<version>/schema.json`

Validated against [`schemas/release-schema-v1.json`](../schemas/release-schema-v1.json). Generating this JSON as a small build step from the firmware's command/settings table (a C/Python header emitter or Makefile target) guarantees zero drift between firmware CLI and web UI:

```json
{
  "schema": "halikey-release-schema-v1",
  "version": "2026-12-17.0",
  "label": "2026-12-17.0 (Unified Pro + MIDI/MIDI+)",
  "notes": "Unified firmware release.",
  "artifacts": {
    "uf2": "../flasher/firmware-current.uf2",
    "wasm": null,
    "js": null
  },
  "devices": {
    "pro": {
      "settings": [
        "mode", "wpm", "wordWpm", "wpmmin", "wpmmax", "weights",
        "swap", "amemory", "interrupt", "swmsg",
        "tone", "sidetone", "ramp", "volmode",
        "pttkey", "pttlead", "ptthang", "breakin",
        "led", "ledbrightness", "menutimeout", "debounce", "timing"
      ],
      "digitalInputs": [
        "paddle-tip", "paddle-ring", "paddle-sleeve",
        "ptt-tip", "ptt-ring", "ptt-sleeve", "ohis-ptt",
        "button-1", "button-2", "button-3", "button-4"
      ],
      "knobInputs": ["usb-knob", "morse-knob", "speed-knob"],
      "defaultOverrides": { "ledbrightness": 50 }
    },
    "midi-plus": {
      "settings": [
        "wpm", "weights", "swap", "interrupt",
        "pttkey", "pttlead", "ptthang", "breakin",
        "led", "ledbrightness", "debounce", "timing"
      ],
      "digitalInputs": ["paddle-tip", "paddle-ring", "paddle-sleeve"],
      "knobInputs": [],
      "defaultOverrides": { "ledbrightness": 100 }
    },
    "midi": {
      "settings": [
        "wpm", "weights", "swap", "interrupt",
        "ptttip", "pttkey", "pttlead", "ptthang", "breakin",
        "led", "ledbrightness", "debounce", "timing"
      ],
      "digitalInputs": ["paddle-tip", "paddle-ring"],
      "knobInputs": [],
      "defaultOverrides": { "ledbrightness": 100, "ptttip": true }
    }
  }
}
```

You can also include optional `"settingOverrides"` per release (e.g. if a future release changes a setting's `min`, `max`, `default`, or `options`) and the configurator will honor them automatically without requiring a frontend deploy.

## 3. Optional Future Upgrade: Exact Firmware Simulator via WASM

Right now the in-browser simulator (`src/sim/virtual_device.js`) is a clean-room behavioral model written from the public User's Guides. No changes to the `.uf2` binary are ever needed.

If you later want the in-browser simulator to run the **exact compiled C/C++ firmware logic** for every release without maintaining two copies of the keyer/CLI/menu code, add a second Emscripten build target to the firmware build (without touching the RP2040/RP2350 `.uf2` build) that swaps hardware calls for a ~10-function `sim_hal.h` shim:

```c
// Inputs into the firmware core
void sim_init(int device_model, uint32_t now_ms); // 0=pro, 1=midi-plus, 2=midi
void sim_tick(uint32_t now_ms);
void sim_set_input(int input_id, bool active);
void sim_set_knob(int knob_id, float normalized_0_to_1);
void sim_serial_rx(const char *line);

// Outputs back to JS (callbacks or polled buffers)
void sim_hal_serial_tx(const char *text);
void sim_hal_midi_note(uint8_t note, bool on, uint32_t delta_ms);
void sim_hal_sidetone(bool key_down, uint16_t freq_hz, uint8_t ramp_ms);
void sim_hal_oled_framebuffer(const uint8_t *buf_128x32);
void sim_hal_leds(const uint32_t *rgb_array, int count);
```

Publishing `halikey-sim.wasm` + `halikey-sim.js` alongside `schema.json` in `releases/<version>/` lets the simulator load the exact firmware engine for whatever version is selected or connected, while keeping the JS behavioral model as an instant offline fallback.
