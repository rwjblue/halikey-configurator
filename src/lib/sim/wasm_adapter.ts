/**
 * Optional Emscripten WASM firmware simulator adapter (ABI v1).
 *
 * Implements the browser-side bridge for `sim_hal.h` documented in
 * `docs/RELEASE_ARTIFACTS.md`, allowing the Interactive Simulator to run
 * Halibut Electronics' real compiled C/C++ firmware core for any firmware
 * release that publishes `halikey-sim.js` + `halikey-sim.wasm`.
 *
 * Pure DOM-free module (runnable and testable in Node with a mocked Emscripten module).
 */

export const HALIKEY_SIM_ABI_VERSION = 1;

export const WASM_DEVICE_MAP = Object.freeze({
  pro: 0,
  "midi-plus": 1,
  midi: 2,
});

export const WASM_INPUT_MAP = Object.freeze({
  "paddle-tip": 0,
  "paddle-ring": 1,
  "paddle-sleeve": 2,
  "ptt-tip": 3,
  "ptt-ring": 4,
  "ptt-sleeve": 5,
  "ohis-ptt": 6,
  "button-1": 7,
  "button-2": 8,
  "button-3": 9,
  "button-4": 10,
});

export const WASM_KNOB_MAP = Object.freeze({
  "usb-knob": 0,
  "morse-knob": 1,
  "speed-knob": 2,
});

const NOTE_TO_ROLE = Object.freeze({
  20: "dit",
  21: "dah",
  30: "straight",
  31: "ptt",
});

function rgbToHex(rgb) {
  const n = (rgb >>> 0) & 0xffffff;
  if (n === 0) return "off";
  return `#${n.toString(16).padStart(6, "0")}`;
}

/**
 * Resolve an artifact URL relative to a release's `schema.json` URL.
 */
export function resolveArtifactUrl(artifactPath, schemaUrl) {
  if (!artifactPath || typeof artifactPath !== "string") return null;
  if (/^https?:\/\//i.test(artifactPath)) return artifactPath;
  if (!schemaUrl) return artifactPath;
  try {
    return new URL(artifactPath, schemaUrl).href;
  } catch {
    return artifactPath;
  }
}

/**
 * Wraps an instantiated Emscripten HaliKey module (`createHaliKeySim`) into a
 * simulator device controller matching the `VirtualHaliKeyPro` interface.
 */
export class WasmHaliKeyDevice {
  mod: any;
  isWasm: any;
  deviceModel: any;
  firmwareVersion: any;
  deviceId: any;
  _serialBuffer: any;
  consoleLog: any;
  midiLog: any;
  midiEventSeq: any;
  midiState: any;
  audioState: any;
  oledText: any;
  ledRgb: any;
  knobs: any;

  constructor(emModule, { deviceModel = "pro", firmwareVersion = "wasm", now = 0 } = {}) {
    this.mod = emModule;
    this.isWasm = true;
    this.deviceModel = WASM_DEVICE_MAP[deviceModel] !== undefined ? deviceModel : "pro";
    this.firmwareVersion = firmwareVersion;
    this.deviceId = "WASM";

    this._serialBuffer = [];
    this.consoleLog = [];
    this.midiLog = [];
    this.midiEventSeq = 0;
    this.midiState = { dit: false, dah: false, straight: false, ptt: false };
    this.audioState = { keyDown: false, freq: 600, rampMs: 5, rxGain: 0.72, sidetoneGain: 0.55 };
    this.oledText = { topLeft: "HaliKey", bottomLeft: "", right: "" };
    this.ledRgb = [0, 0, 0, 0, 0];
    this.knobs = { "usb-knob": 0.72, "morse-knob": 0.55, "speed-knob": 0.4 };

    // Wire Module.halikeyHal callbacks invoked by EM_JS in sim_hal.c
    this.mod.halikeyHal = {
      serialTx: (text) => {
        const s = String(text ?? "");
        this._serialBuffer.push(s);
        this.consoleLog.push({ time: Date.now(), text: s });
      },
      midiNote: (note, on, deltaMs) => {
        const role = NOTE_TO_ROLE[note] || `note${note}`;
        if (role in this.midiState) this.midiState[role] = Boolean(on);
        this.midiLog.push({ seq: ++this.midiEventSeq, note, role, on: Boolean(on), deltaMs: deltaMs ?? null });
        if (this.midiLog.length > 250) this.midiLog.shift();
      },
      audio: (state) => {
        if (state && typeof state === "object") {
          this.audioState = { ...this.audioState, ...state };
        }
      },
      ledRgb: (index, rgb) => {
        if (index >= 0 && index < this.ledRgb.length) {
          this.ledRgb[index] = rgb >>> 0;
        }
      },
      oledText: (topLeft, bottomLeft, right) => {
        this.oledText = {
          topLeft: String(topLeft ?? ""),
          bottomLeft: String(bottomLeft ?? ""),
          right: String(right ?? ""),
        };
      },
    };

    const abi = typeof this.mod._sim_abi_version === "function" ? this.mod._sim_abi_version() : HALIKEY_SIM_ABI_VERSION;
    if (abi !== HALIKEY_SIM_ABI_VERSION) {
      throw new Error(`Unsupported HaliKey WASM simulator ABI version ${abi} (expected ${HALIKEY_SIM_ABI_VERSION}).`);
    }

    this.mod._sim_init(WASM_DEVICE_MAP[this.deviceModel], Math.floor(now) >>> 0);
  }

  boot(now = 0) {
    this.mod._sim_boot?.(Math.floor(now) >>> 0);
  }

  step(now = 0) {
    this.mod._sim_tick?.(Math.floor(now) >>> 0);
  }

  setInput(inputId, active) {
    const idx = WASM_INPUT_MAP[inputId];
    if (idx === undefined) return;
    this.mod._sim_set_input?.(idx, active ? 1 : 0);
  }

  setKnob(knobId, value) {
    const idx = WASM_KNOB_MAP[knobId];
    if (idx === undefined) return;
    const clamped = Math.max(0, Math.min(1, Number(value) || 0));
    this.knobs[knobId] = clamped;
    this.mod._sim_set_knob?.(idx, clamped);
  }

  execCommand(commandLine) {
    this._serialBuffer.length = 0;
    const line = String(commandLine || "").trim();
    if (!line) return "";
    if (typeof this.mod.ccall === "function") {
      this.mod.ccall("sim_serial_rx", null, ["string"], [line]);
    } else if (typeof this.mod._sim_serial_rx === "function") {
      this.mod._sim_serial_rx(line);
    }
    return this._serialBuffer.join("\n").trim();
  }

  get sidetoneActive() {
    return Boolean(this.audioState.keyDown);
  }

  getAudioMixGains() {
    return {
      rxGain: this.audioState.rxGain,
      sidetoneGain: this.audioState.sidetoneGain,
    };
  }

  getOledState() {
    return { ...this.oledText };
  }

  getOledFramebuffer() {
    if (typeof this.mod._sim_get_oled_fb !== "function" || !this.mod.HEAPU8) return null;
    const ptr = this.mod._sim_get_oled_fb();
    if (!ptr) return null;
    return this.mod.HEAPU8.subarray(ptr, ptr + 512);
  }

  getLedState() {
    return {
      brightness: 1,
      status: rgbToHex(this.ledRgb[0]),
      msgs: {
        "1": rgbToHex(this.ledRgb[1]),
        "2": rgbToHex(this.ledRgb[2]),
        "3": rgbToHex(this.ledRgb[3]),
        "4": rgbToHex(this.ledRgb[4]),
      },
      ohisGreen: true,
      ohisYellow: false,
    };
  }
}

/**
 * Dynamically import a release's Emscripten ES module (`halikey-sim.js`) and
 * instantiate a `WasmHaliKeyDevice`. Returns null if the release has no WASM artifacts.
 */
export async function loadWasmSimulatorForRelease(releaseEntry, { deviceModel = "pro", now = 0, importImpl = null } = {}) {
  const artifacts = releaseEntry?.schema?.artifacts;
  if (!artifacts?.js || !artifacts?.wasm) return null;

  const jsUrl = resolveArtifactUrl(artifacts.js, releaseEntry.url);
  const wasmUrl = resolveArtifactUrl(artifacts.wasm, releaseEntry.url);
  const loader = importImpl || ((u) => import(u));
  const modExports = await loader(jsUrl);
  const factory = modExports.default || modExports.createHaliKeySim;
  if (typeof factory !== "function") {
    throw new Error(`WASM loader at ${jsUrl} did not export default createHaliKeySim factory.`);
  }
  const emModule = await factory({
    locateFile: (path) => (path.endsWith(".wasm") ? wasmUrl : resolveArtifactUrl(path, jsUrl)),
  });
  return new WasmHaliKeyDevice(emModule, {
    deviceModel,
    firmwareVersion: releaseEntry.resolvedVersion || "wasm",
    now,
  });
}
