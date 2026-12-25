# HaliKey Versioned Release Artifacts & Simulator Bridge Spec

> **Flexible contract — happy to adapt!**  
> Everything in this document is a concrete, ready-to-implement starting spec so you (or a coding agent) can add release artifacts to `HaliKey-Releases` without guessing. **Nothing here is set in stone** — if a different file layout, JSON shape, C header signature, or build convention is cleaner for your firmware codebase, tell me and I will happily adapt the web configurator and simulator to match your side.

## Goals

1. **Zero changes to `.uf2` hardware binaries.** Your RP2040 / RP2350 firmware builds stay completely untouched.
2. **Every firmware release stays 100% accurate forever.** Not everyone is running the latest firmware. Publishing a small `schema.json` alongside each release lets the configurator inspect `/show`, pull the exact artifact for the connected version, and show the exact commands, ranges, defaults, and inputs that version supports.
3. **Optional exact-firmware browser simulation via WASM.** Adding a separate Emscripten build target (`halikey-sim.js` + `halikey-sim.wasm`) in the same release directory lets the browser simulator execute the **real compiled C/C++ firmware logic** for any historical or current release instead of a JavaScript approximation.

You can implement **Part 1 + Part 2 (`index.json` + `schema.json`)** first — the live configurator already consumes them today — and add **Part 3 (`halikey-sim.wasm`)** whenever you want (or all at once).

---

## Release Tree Directory Layout

Recommended layout inside `Halibut-Electronics/HaliKey-Releases` (or `static.electronics.halibut.com/HaliKey-Releases/`):

```text
HaliKey-Releases/
├── flasher/
│   ├── firmware-current.uf2
│   └── built.js                     # existing: document.write("2026-12-21.0");
└── releases/
    ├── index.json                   # manifest of all published releases + latest pointer
    ├── 2026-12-21.0/
    │   ├── firmware.uf2             # optional archived UF2 for this release
    │   ├── schema.json              # REQUIRED: configurator capabilities for this version
    │   ├── halikey-sim.js           # OPTIONAL: Emscripten ES module loader
    │   └── halikey-sim.wasm         # OPTIONAL: Emscripten compiled firmware core
    └── 2027-02-01.0/
        ├── firmware.uf2
        ├── schema.json
        ├── halikey-sim.js
        └── halikey-sim.wasm
```

### CORS & Hosting Notes

- **GitHub Pages** (`https://halibut-electronics.github.io/HaliKey-Releases/releases/...`) automatically serves `Access-Control-Allow-Origin: *`, so the configurator can fetch `index.json`, `schema.json`, and `halikey-sim.js`/`.wasm` cross-origin with no extra configuration.
- If hosted on `static.electronics.halibut.com`, serve `.json` as `application/json`, `.js` as `text/javascript`, and `.wasm` as `application/wasm` (with `Access-Control-Allow-Origin: *` if the configurator lives on another origin).
- **Testing locally before publishing:** The configurator supports `?releaseBaseUrl=` (restricted to loopback `localhost`/`127.0.0.1`/`[::1]` or trusted `https://` Halibut Electronics origins) or `window.HALIKEY_CONFIG_BRANDING = { releaseBaseUrl: "..." }`. You can serve your local `releases/` folder with any static server and test immediately against the live site:
  ```text
  https://rwjblue.github.io/halikey-configurator/?releaseBaseUrl=http://127.0.0.1:8000/releases
  ```

---

## Part 1: `releases/index.json`

Fetched once on page load (`<releaseBaseUrl>/index.json`, `cache: "no-cache"`). Lists available firmware releases (newest first) and identifies the current `latest` release so the configurator can display an *"Update available"* banner when a connected unit is behind.

```json
{
  "schema": "halikey-release-index-v1",
  "latest": "2026-12-21.0",
  "releases": [
    {
      "version": "2026-12-21.0",
      "label": "2026-12-21.0 (Unified Pro + MIDI/MIDI+)",
      "date": "2026-12-21",
      "notes": "Unified HaliKey firmware covering HaliKey Pro, HaliKey MIDI+, and HaliKey MIDI.",
      "artifacts": {
        "schema": "2026-12-21.0/schema.json",
        "uf2": "../flasher/firmware-current.uf2",
        "js": "2026-12-21.0/halikey-sim.js",
        "wasm": "2026-12-21.0/halikey-sim.wasm"
      }
    }
  ]
}
```

### Field Notes
- `version`: **Must match the exact version string printed on the first line of `/show`** (e.g. `HaliKey Pro firmware 2026-12-21.0` → `"2026-12-21.0"`). Version comparison parses `YYYY-MM-DD.N` chronologically.
- `artifacts.js` / `artifacts.wasm`: Set to `null` (or omit) for releases that do not ship a WASM simulator build; the configurator will automatically use its built-in JS behavioral simulator for those releases.
- `legacy`: Optional boolean (`true`) for historical pre-rewrite MIDI releases that do not support `/dump` or `/map`.

---

## Part 2: `releases/<version>/schema.json`

Fetched automatically whenever a user selects a release or connects a device whose `/show` reports `<version>` (`<releaseBaseUrl>/<version>/schema.json`). Documented by JSON Schema [`public/schemas/release-schema-v1.json`](../public/schemas/release-schema-v1.json).

### How to Generate It
The cleanest approach is a tiny script in your firmware build/release pipeline (Python, Node, or a small C host binary compiled from your firmware's own command/config table headers) that emits `schema.json` from the same `#define`s / tables your firmware compiles with. That guarantees the configurator can never drift out of sync with firmware ranges, defaults, or supported commands.

### Full Example (`releases/2026-12-21.0/schema.json`)

```json
{
  "schema": "halikey-release-schema-v1",
  "version": "2026-12-21.0",
  "label": "2026-12-21.0 (Unified Pro + MIDI/MIDI+)",
  "notes": "Unified HaliKey firmware covering Pro, MIDI+, and MIDI.",
  "artifacts": {
    "uf2": "../flasher/firmware-current.uf2",
    "js": null,
    "wasm": null
  },
  "devices": {
    "pro": {
      "settings": [
        "mode", "wpm", "wordWpm", "wpmmin", "wpmmax", "weights",
        "swap", "amemory", "interrupt", "swmsg",
        "tone", "sidetone", "ramp", "volmode",
        "pttkey", "pttlead", "ptthang", "breakin",
        "led", "ledbrightness", "menutimeout", "debounce", "timing", "debug"
      ],
      "digitalInputs": [
        "paddle-tip", "paddle-ring", "paddle-sleeve",
        "ptt-tip", "ptt-ring", "ptt-sleeve", "ohis-ptt",
        "button-1", "button-2", "button-3", "button-4"
      ],
      "knobInputs": ["usb-knob", "morse-knob", "speed-knob"],
      "defaultOverrides": {
        "ledbrightness": 50
      },
      "settingOverrides": {}
    },
    "midi-plus": {
      "settings": [
        "wpm", "wordWpm", "weights", "swap", "interrupt",
        "pttkey", "pttlead", "ptthang", "breakin",
        "led", "ledbrightness", "debounce", "timing", "debug"
      ],
      "digitalInputs": ["paddle-tip", "paddle-ring", "paddle-sleeve"],
      "knobInputs": [],
      "defaultOverrides": {
        "ledbrightness": 100
      },
      "settingOverrides": {}
    },
    "midi": {
      "settings": [
        "ptttip", "wpm", "wordWpm", "weights", "swap", "interrupt",
        "pttkey", "pttlead", "ptthang", "breakin",
        "led", "ledbrightness", "debounce", "timing", "debug"
      ],
      "digitalInputs": ["paddle-tip", "paddle-ring"],
      "knobInputs": [],
      "defaultOverrides": {
        "ledbrightness": 100,
        "ptttip": true
      },
      "settingOverrides": {}
    }
  }
}
```

### Canonical Setting Keys & CLI Mapping

| Key | CLI Command | Type | Default (`pro` / `midi`+) | Range / Options |
| --- | --- | --- | --- | --- |
| `mode` | `/mode` | `enum` | `"b"` (Pro only) | `"b"`, `"a"`, `"straight"`, `"sw"` |
| `wpm` | `/wpm` | `int` | `20` | `5`–`60` |
| `wordWpm` | `/wpm <c> <w>` | `nullableInt` | `null` | `null` or `5`–`wpm` (Farnsworth; Pro, MIDI+, MIDI) |
| `wpmmin` | `/wpmmin` | `int` | `10` (Pro only) | `5`–`59` (`< wpmmax`) |
| `wpmmax` | `/wpmmax` | `int` | `35` (Pro only) | `6`–`60` (`> wpmmin`) |
| `weights` | `/weights` | `weights` | `{dah:3, charSpace:3, wordSpace:7}` | dah `1.5`–`6`, char `1`–`15`, word `2`–`30` |
| `swap` | `/swap` | `bool` | `false` | `on` / `off` |
| `amemory` | `/amemory` | `bool` | `true` (Pro only) | `on` / `off` |
| `interrupt` | `/interrupt` | `bool` | `true` | `on` / `off` |
| `swmsg` | `/swmsg` | `bool` | `true` (Pro only) | `on` / `off` |
| `tone` | `/tone` | `int` | `600` (Pro only) | `10`–`4000` Hz (OLED menu: `300`–`1500`) |
| `sidetone` | `/sidetone` | `bool` | `true` (Pro only) | `on` / `off` |
| `ramp` | `/ramp` | `int` | `5` (Pro only) | `1`–`20` ms |
| `volmode` | `/volmode` | `enum` | `"usb"` (Pro only) | `"usb"`, `"all"` |
| `ptttip` | `/ptttip` | `bool` | `true` (MIDI only) | `on` / `off` |
| `pttkey` | `/pttkey` | `bool` | `false` | `on` / `off` |
| `pttlead` | `/pttlead` | `int` | `0` | `0`–`500` ms |
| `ptthang` | `/ptthang` | `int` | `250` | `0`–`5000` ms |
| `breakin` | `/breakin` | `bool` | `false` | `on` / `off` |
| `led` | `/led` | `bool` | `true` | `on` / `off` |
| `ledbrightness` | `/ledbrightness` | `int` | `50` (Pro) / `100` (MIDI/MIDI+) | `0`–`100` % |
| `menutimeout` | `/menutimeout` | `int` | `30` (Pro only) | `0`–`3600` s (`0` = never) |
| `debounce` | `/debounce` | `debounce` | `"auto"` | `"auto"` or `0`–`50` ms |
| `timing` | `/timing` | `bool` | `true` | `on` / `off` |
| `debug` | `/debug` | `bool` | `false` | `on` / `off` |

### Overriding Ranges or Options Per Release (`settingOverrides`)
If a future release changes a setting's bounds, default, label, or options (for example bumping `/wpm` max to `80` or adding a new keyer mode), emit `settingOverrides` inside `devices.<model>` and the configurator applies it automatically with no frontend update required:

```json
"settingOverrides": {
  "wpm": { "min": 5, "max": 80, "default": 20 },
  "ptthang": { "min": 0, "max": 10000 }
}
```

### Device Detection Contract (`/show` + `/dump`)
When a user connects a physical unit over USB WebSerial:
1. The configurator filters on `VID 0x2E8A`, `PID 0x10CD` (Pro) and `PID 0x10CC` (MIDI / MIDI+).
2. It runs `/show` and parses:
   - First line: `HaliKey Pro firmware <version>` or `HaliKey MIDI firmware <version>`
   - `Hardware: <hw>` (e.g. `v3.0`, `v2.2`, `v2.1`)
   - `Device ID: <4-char-id>` (e.g. `7K3Q`)
   - `Inputs disabled: <comma-separated input names>` (if any TRS/TS shorts were disabled at boot)
   - Legacy pre-rewrite MIDI firmware: `Built: <date> Hash: <hash>` + `LEDs:` / `Timing:` / `PTT:` lines
3. It runs `/dump` (skipped on legacy pre-rewrite MIDI) and distinguishes `midi-plus` vs `midi` by checking whether `paddle-sleeve` appears (or `v2.2` / `MIDI+` in `/show`) vs `/ptttip` (original `midi`).

---

## Part 3 (Optional): Exact-Firmware WASM Simulator (`halikey-sim.wasm`)

If you want the browser's **Interactive Simulator** to execute your **real compiled C/C++ firmware logic** (keyer state machine, CLI parser, `/show`, `/dump`, OLED menu, LEDs, PTT timing, boot-short check) for every release, add an Emscripten build target that compiles your firmware's hardware-independent logic against the tiny `sim_hal.h` shim below.

The web app already includes the matching TypeScript bridge in [`src/lib/sim/wasm_adapter.ts`](../src/lib/sim/wasm_adapter.ts) implementing **ABI v1**.

### Architecture Sketch

```text
  RP2040 / RP2350 Build (.uf2)               Browser WASM Build (halikey-sim.wasm)
  ────────────────────────────               ─────────────────────────────────────
  firmware core (keyer, CLI, menu, LEDs)     SAME firmware core (untouched!)
             │                                          │
             ▼                                          ▼
  pico_hal.c (Pico SDK GPIO, ADC,            sim_hal.c (~120 lines of C using
  TinyUSB CDC/MIDI/Audio, I2C OLED,          EM_JS hooks into JS browser bridge)
  NeoPixel PIO, Flash)
```

If your firmware core already separates hardware I/O from keyer/CLI/menu logic (or can behind a thin HAL header), no Pico SDK, TinyUSB, I2C, or flash code needs to compile under Emscripten — only the core logic + `sim_hal.c`.

### Complete `sim_hal.h` (ABI v1)

Copy-paste this header directly into your firmware repo (e.g. `sim/sim_hal.h`):

```c
#ifndef HALIKEY_SIM_HAL_H
#define HALIKEY_SIM_HAL_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define HALIKEY_SIM_ABI_VERSION 1

/* Hardware model IDs passed to sim_init() */
typedef enum {
  HALIKEY_DEV_PRO       = 0, /* HaliKey Pro (RP2350, v3.0) */
  HALIKEY_DEV_MIDI_PLUS = 1, /* HaliKey MIDI+ (RP2040, 3 TRRS inputs) */
  HALIKEY_DEV_MIDI      = 2  /* HaliKey MIDI (RP2040, 2 TRS inputs + /ptttip) */
} halikey_sim_device_t;

/* Digital input IDs passed to sim_set_input() */
typedef enum {
  HALIKEY_IN_PADDLE_TIP    = 0,
  HALIKEY_IN_PADDLE_RING   = 1,
  HALIKEY_IN_PADDLE_SLEEVE = 2,
  HALIKEY_IN_PTT_TIP       = 3,
  HALIKEY_IN_PTT_RING      = 4,
  HALIKEY_IN_PTT_SLEEVE    = 5,
  HALIKEY_IN_OHIS_PTT      = 6,
  HALIKEY_IN_BUTTON_1      = 7,
  HALIKEY_IN_BUTTON_2      = 8,
  HALIKEY_IN_BUTTON_3      = 9,
  HALIKEY_IN_BUTTON_4      = 10,
  HALIKEY_IN_COUNT         = 11
} halikey_sim_input_t;

/* Rotary knob IDs passed to sim_set_knob() (HaliKey Pro only) */
typedef enum {
  HALIKEY_KNOB_USB   = 0,
  HALIKEY_KNOB_MORSE = 1,
  HALIKEY_KNOB_SPEED = 2,
  HALIKEY_KNOB_COUNT = 3
} halikey_sim_knob_t;

/* RGB LED indices passed to sim_hal_led_rgb() */
typedef enum {
  HALIKEY_LED_STATUS = 0, /* Tx LED on Pro; single RGB Status LED on MIDI/MIDI+ */
  HALIKEY_LED_MSG1   = 1, /* Pro only */
  HALIKEY_LED_MSG2   = 2, /* Pro only */
  HALIKEY_LED_MSG3   = 3, /* Pro only */
  HALIKEY_LED_MSG4   = 4, /* Pro only */
  HALIKEY_LED_COUNT  = 5
} halikey_sim_led_t;

/* ---------------------------------------------------------------------------
 * Functions EXPORTED from WASM -> called by the browser (JS)
 * --------------------------------------------------------------------------- */

/* Return HALIKEY_SIM_ABI_VERSION (1). */
int  sim_abi_version(void);

/* Initialize firmware for the given model at timestamp now_ms.
 * Also runs power-on boot checks (including TRS/TS Ring/Sleeve short detection
 * using whatever input states were set via sim_set_input prior to sim_boot). */
void sim_init(int device_model, uint32_t now_ms);

/* Simulate a power cycle (preserves saved flash settings, clears volatile state,
 * re-runs boot-time input short detection). */
void sim_boot(uint32_t now_ms);

/* Advance firmware main loop to now_ms (called ~60Hz by requestAnimationFrame,
 * or deterministically in unit tests). */
void sim_tick(uint32_t now_ms);

/* Set physical contact closure state: active=1 (closed to ground), active=0 (open). */
void sim_set_input(int input_id, int active);

/* Set rotary potentiometer position normalized to [0.0f, 1.0f]. */
void sim_set_knob(int knob_id, float normalized_0_to_1);

/* Deliver a single CLI command line (e.g. "/wpm 24" or "/show") to the
 * firmware's serial console parser. Any response is emitted via sim_hal_serial_tx(). */
void sim_serial_rx(const char *line);

/* Optional: return pointer to a 512-byte (128x32, 1bpp SSD1306 page-ordered)
 * monochrome framebuffer, or NULL if using sim_hal_oled_text() instead. */
const uint8_t *sim_get_oled_fb(void);

/* ---------------------------------------------------------------------------
 * Callbacks CALLED by WASM -> handled by the browser (implement in sim_hal.c)
 * --------------------------------------------------------------------------- */

/* Emit serial console text (response to sim_serial_rx or boot notices). */
void sim_hal_serial_tx(const char *utf8_text);

/* Emit a MoMIDI Note ON/OFF event (note: 20, 21, 30, or 31; delta_ms: -1 if timing off). */
void sim_hal_midi_note(uint8_t note, bool on, int32_t delta_ms);

/* Update Pro hardware sidetone & audio mixer state.
 * rx_gain and sidetone_gain are linear [0.0f, 1.0f]. */
void sim_hal_audio(bool key_down, uint16_t tone_hz, uint8_t ramp_ms,
                   float rx_gain, float sidetone_gain);

/* Update one RGB LED. rgb is packed 0x00RRGGBB (already scaled by brightness, or 0 for off). */
void sim_hal_led_rgb(int led_index, uint32_t rgb);

/* Lightweight OLED text update (used if sim_get_oled_fb() returns NULL).
 * Any pointer may be "" for blank. */
void sim_hal_oled_text(const char *top_left, const char *bottom_left, const char *right);

#ifdef __cplusplus
}
#endif

#endif /* HALIKEY_SIM_HAL_H */
```

### Drop-in `sim_hal.c` Emscripten Glue

Your agent can drop these `EM_JS` wrappers straight into `sim/sim_hal.c` — they forward every hardware output cleanly into `Module.halikeyHal` (provided by [`src/lib/sim/wasm_adapter.ts`](../src/lib/sim/wasm_adapter.ts)):

```c
#include "sim_hal.h"
#include <emscripten/emscripten.h>

EM_JS(void, js_serial_tx, (const char *ptr), {
  Module.halikeyHal?.serialTx?.(UTF8ToString(ptr));
});

EM_JS(void, js_midi_note, (int note, int on, int delta_ms), {
  Module.halikeyHal?.midiNote?.(note, Boolean(on), delta_ms < 0 ? null : delta_ms);
});

EM_JS(void, js_audio, (int key_down, int tone_hz, int ramp_ms, float rx_gain, float sidetone_gain), {
  Module.halikeyHal?.audio?.({
    keyDown: Boolean(key_down),
    freq: tone_hz,
    rampMs: ramp_ms,
    rxGain: rx_gain,
    sidetoneGain: sidetone_gain,
  });
});

EM_JS(void, js_led_rgb, (int led_index, uint32_t rgb), {
  Module.halikeyHal?.ledRgb?.(led_index, rgb >>> 0);
});

EM_JS(void, js_oled_text, (const char *top_left, const char *bottom_left, const char *right), {
  Module.halikeyHal?.oledText?.(
    UTF8ToString(top_left),
    UTF8ToString(bottom_left),
    UTF8ToString(right)
  );
});

void sim_hal_serial_tx(const char *text) { js_serial_tx(text ? text : ""); }
void sim_hal_midi_note(uint8_t note, bool on, int32_t delta_ms) { js_midi_note(note, on ? 1 : 0, delta_ms); }
void sim_hal_audio(bool key_down, uint16_t tone_hz, uint8_t ramp_ms, float rx_gain, float sidetone_gain) {
  js_audio(key_down ? 1 : 0, tone_hz, ramp_ms, rx_gain, sidetone_gain);
}
void sim_hal_led_rgb(int led_index, uint32_t rgb) { js_led_rgb(led_index, rgb); }
void sim_hal_oled_text(const char *tl, const char *bl, const char *r) {
  js_oled_text(tl ? tl : "", bl ? bl : "", r ? r : "");
}
```

### Emscripten Build Command

Compile as a clean ES6 module with no global leakage:

```sh
emcc \
  sim/sim_hal.c \
  sim/sim_main.c \
  src/keyer.c src/cli.c src/config.c src/messages.c src/menu.c \
  -Isim -Isrc -DHALIKEY_SIM=1 \
  -O2 \
  -sMODULARIZE=1 \
  -sEXPORT_ES6=1 \
  -sEXPORT_NAME=createHaliKeySim \
  -sENVIRONMENT=web \
  -sEXPORTED_FUNCTIONS='["_sim_abi_version","_sim_init","_sim_boot","_sim_tick","_sim_set_input","_sim_set_knob","_sim_serial_rx","_sim_get_oled_fb","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["ccall","cwrap","UTF8ToString","stringToUTF8","lengthBytesUTF8","HEAPU8"]' \
  -o releases/2026-12-21.0/halikey-sim.js
```

Emscripten outputs two files side by side:
- `releases/<version>/halikey-sim.js` (~15–25 KB)
- `releases/<version>/halikey-sim.wasm` (~30–80 KB gzipped)

Then set `"js": "halikey-sim.js"` and `"wasm": "halikey-sim.wasm"` (relative to `schema.json`, or full URLs) in `releases/<version>/schema.json` and `releases/index.json`.

### Flash Persistence in WASM
In the browser simulator, `sim_hal_flash_save` / `sim_hal_flash_load` can simply keep an in-memory byte buffer (a static `uint8_t sim_flash[4096]` inside `sim_hal.c`) so `/save`, 15-second auto-save, `/reboot`, and `/wipe` behave identically to real flash across `sim_boot()` power cycles without touching real hardware flash APIs.

---

## Agent Implementation Checklist (For `HaliKey-Releases`)

If you hand this document to a coding agent inside the `HaliKey-Releases` repo, here is the exact sequence:

1. **Emit `schema.json` from firmware definitions:**
   - Add a build/release script (e.g. `scripts/generate_release_schema.py` or a Makefile/CMake target) that reads your firmware's actual settings table, ranges, defaults, and input definitions for `pro`, `midi-plus`, and `midi`, and writes `releases/<version>/schema.json` conforming to [`public/schemas/release-schema-v1.json`](../public/schemas/release-schema-v1.json).
2. **Maintain `releases/index.json`:**
   - Update your release script so cutting a release appends/prepends the new `<version>` entry to `releases/index.json` and updates `"latest"`.
   - Backfill any older supported releases you want historical users to be able to configure cleanly.
3. **(Optional) Add the Emscripten `halikey-sim` build target:**
   - Ensure core logic (keyer, CLI, settings, messages, menu, LEDs) compiles cleanly without Pico SDK headers when `-DHALIKEY_SIM=1` is defined.
   - Add `sim/sim_hal.h` and `sim/sim_hal.c` (using the snippets above, or propose any tweaks that fit your code better).
   - Emit `releases/<version>/halikey-sim.js` + `halikey-sim.wasm` and populate `artifacts.js` / `artifacts.wasm` in `schema.json` and `index.json`.
4. **Verify end-to-end against the live configurator:**
   - Serve the `HaliKey-Releases` root locally on port `8000` (with CORS enabled, e.g. `npx serve --cors .`) and open:
     ```text
     https://rwjblue.github.io/halikey-configurator/?releaseBaseUrl=http://127.0.0.1:8000/releases
     ```
   - Confirm the **Firmware release** dropdown lists your releases and the provenance badge changes from `Bundled` to **`Release tree`**.
   - Switch between **HaliKey Pro**, **HaliKey MIDI+**, and **HaliKey MIDI** and confirm settings, defaults, and inputs match your firmware.
   - If you built `halikey-sim.wasm`, open `#simulator`, run `/show` and `/dump` in the Virtual Serial Console, test paddles and `/sendmsg 1`, and verify real firmware responses!

---

## Want to Adjust Anything?

This spec is designed to meet your firmware halfway. If your firmware:
- uses different setting/input names or a flat command list format,
- prefers a single JSON file over per-release `schema.json`,
- wants a simpler polling C API instead of `EM_JS` callbacks (or C++ `embind`), or
- already has an existing build script layout,

just send over whatever format is most natural for your repo — updating [`src/lib/release_registry.ts`](../src/lib/release_registry.ts) and [`src/lib/sim/wasm_adapter.ts`](../src/lib/sim/wasm_adapter.ts) on the web side takes minutes.
