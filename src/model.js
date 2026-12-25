/**
 * HaliKey family configuration schema, per-device capability profiles
 * (HaliKey Pro, HaliKey MIDI+, HaliKey MIDI), factory defaults, and validation.
 *
 * Pure DOM-free module usable in browser and Node tests.
 * Reference: HaliKey Pro & HaliKey User's Guides (firmware 2026-12-17.0).
 */

export const PRESET_SCHEMA = "halikey-preset-v1";
export const LEGACY_PRESET_SCHEMA = "halikey-pro-preset-v1";
export const PRESET_MAX_BYTES = 64 * 1024;

export const USB_VID = 0x2e8a; // Raspberry Pi
export const USB_PID_PRO = 0x10cd; // Halibut Electronics HaliKey (MIDI & Pro)
export const USB_PID_MIDI = 0x10cc; // Alternate HaliKey MIDI PID (if present)

export const DEFAULT_FIRMWARE_VERSION = "2026-12-21.0";

export const KEYER_MODES = Object.freeze([
  { id: "b", label: "Iambic B", oledLabel: "Iambic B", description: "Hardware iambic keyer (Mode B, default). Sends MoMIDI Note 30 (Straight Key) with ~2ms sidetone." },
  { id: "a", label: "Iambic A", oledLabel: "Iambic A", description: "Hardware iambic keyer (Mode A). Sends MoMIDI Note 30 (Straight Key) with ~2ms sidetone." },
  { id: "straight", label: "Straight Key", oledLabel: "Straight Key", description: "Direct contact closure for a straight key or bug. Sends Note 30 with ~2ms sidetone." },
  { id: "sw", label: "Software Keyer", oledLabel: "Software", description: "Backwards-compatible with HaliKey MIDI. Sends raw Notes 20 & 21 to computer software keyer." },
]);

export const VOLUME_MODES = Object.freeze([
  { id: "usb", label: "USB only (Independent)", description: "USB knob controls computer audio only; Morse knob controls sidetone independently." },
  { id: "all", label: "All (Master + Relative)", description: "USB knob controls total headphone volume; Morse knob sets sidetone relative to computer audio." },
]);

export const DIGITAL_INPUTS = Object.freeze([
  { id: "paddle-tip", label: "Paddles Tip", shortLabel: "Tip", group: "paddles", contact: "Tip", defaultAction: "left-paddle" },
  { id: "paddle-ring", label: "Paddles Ring", shortLabel: "Ring", group: "paddles", contact: "Ring 1", defaultAction: "right-paddle" },
  { id: "paddle-sleeve", label: "Paddles Sleeve", shortLabel: "Sleeve", group: "paddles", contact: "Sleeve", defaultAction: "none", trsHazard: true },
  { id: "ptt-tip", label: "PTT Tip", shortLabel: "PTT Tip", group: "ptt", contact: "Tip", defaultAction: "ptt" },
  { id: "ptt-ring", label: "PTT Ring", shortLabel: "PTT Ring", group: "ptt", contact: "Ring 1", defaultAction: "none", tsHazard: true },
  { id: "ptt-sleeve", label: "PTT Sleeve", shortLabel: "PTT Sleeve", group: "ptt", contact: "Sleeve", defaultAction: "none", trsHazard: true },
  { id: "ohis-ptt", label: "OHIS PTT", shortLabel: "OHIS PTT", group: "ohis", contact: "RJ45 Pin 2", defaultAction: "ptt" },
  { id: "button-1", label: "Msg 1 Button", shortLabel: "Msg 1", group: "buttons", contact: "Top ←", defaultAction: "msg1" },
  { id: "button-2", label: "Msg 2 Button", shortLabel: "Msg 2", group: "buttons", contact: "Top ↓", defaultAction: "msg2" },
  { id: "button-3", label: "Msg 3 Button", shortLabel: "Msg 3", group: "buttons", contact: "Top ↑", defaultAction: "msg3" },
  { id: "button-4", label: "Msg 4 Button", shortLabel: "Msg 4", group: "buttons", contact: "Top →", defaultAction: "msg4" },
]);

export const DIGITAL_ACTIONS = Object.freeze([
  { id: "left-paddle", label: "Left Paddle (Dit)", short: "Dit" },
  { id: "right-paddle", label: "Right Paddle (Dah)", short: "Dah" },
  { id: "straight-key", label: "Straight Key", short: "Key" },
  { id: "ptt", label: "PTT", short: "PTT" },
  { id: "msg1", label: "Send Message 1", short: "Msg 1" },
  { id: "msg2", label: "Send Message 2", short: "Msg 2" },
  { id: "msg3", label: "Send Message 3", short: "Msg 3" },
  { id: "msg4", label: "Send Message 4", short: "Msg 4" },
  { id: "none", label: "No Action", short: "None" },
]);

export const KNOB_INPUTS = Object.freeze([
  { id: "usb-knob", label: "USB Volume Knob", defaultAction: "usb-volume" },
  { id: "morse-knob", label: "Morse Volume Knob", defaultAction: "morse-volume" },
  { id: "speed-knob", label: "Speed Knob", defaultAction: "speed" },
]);

export const KNOB_ACTIONS = Object.freeze([
  { id: "usb-volume", label: "USB / Master Volume", short: "USB Vol" },
  { id: "morse-volume", label: "Morse Side-Tone Volume", short: "Sidetone" },
  { id: "speed", label: "Keyer Speed (WPM)", short: "Speed" },
  { id: "none", label: "No Action", short: "None" },
]);

export const DIGITAL_INPUT_IDS = Object.freeze(DIGITAL_INPUTS.map((i) => i.id));
export const DIGITAL_ACTION_IDS = Object.freeze(DIGITAL_ACTIONS.map((a) => a.id));
export const KNOB_INPUT_IDS = Object.freeze(KNOB_INPUTS.map((i) => i.id));
export const KNOB_ACTION_IDS = Object.freeze(KNOB_ACTIONS.map((a) => a.id));
export const ALL_MAPPING_INPUTS = Object.freeze([...DIGITAL_INPUTS, ...KNOB_INPUTS]);
export const MESSAGE_SLOTS = Object.freeze(["1", "2", "3", "4"]);

/**
 * Hardware capability profiles for the three configurable HaliKey devices.
 * (HaliKey Serial uses an FTDI bridge with no firmware or serial CLI.)
 */
export const DEVICE_PROFILES = Object.freeze({
  pro: Object.freeze({
    id: "pro",
    name: "HaliKey Pro",
    shortName: "Pro",
    tagline: "Hardware keyer · USB Audio · OLED · 11 inputs + 3 knobs",
    configurable: true,
    hasFirmware: true,
    chip: "RP2350",
    bootloaderDrive: "RP2350",
    usbPid: USB_PID_PRO,
    userGuideUrl: "https://halibut-electronics.github.io/HaliKey-Releases/HaliKey%20Pro%20User%20Guide.pdf",
    productUrl: "https://electronics.halibut.com/product/halikey-pro/",
    hardwareVersion: "v3.0",
    hasOled: true,
    hasAudio: true,
    hasKnobs: true,
    hasHardwareKeyer: true,
    hasPttSocket: true,
    hasOhis: true,
    hasButtons: true,
    hasTrrsSleeve: true,
    hasPlayMsg: true,
    digitalInputs: DIGITAL_INPUT_IDS,
    knobInputs: KNOB_INPUT_IDS,
    settings: Object.freeze([
      "mode", "wpm", "wordWpm", "wpmmin", "wpmmax", "weights", "swap",
      "amemory", "interrupt", "swmsg", "debounce", "timing",
      "sidetone", "tone", "ramp", "volmode",
      "pttkey", "pttlead", "ptthang", "breakin",
      "led", "ledbrightness", "menutimeout",
    ]),
    defaultOverrides: Object.freeze({
      ledbrightness: 50,
    }),
  }),
  "midi-plus": Object.freeze({
    id: "midi-plus",
    name: "HaliKey MIDI+",
    shortName: "MIDI+",
    tagline: "USB MIDI dongle · 3 TRRS inputs (Tip/Ring/Sleeve) · 4 messages",
    configurable: true,
    hasFirmware: true,
    chip: "RP2040",
    bootloaderDrive: "RPI-RP2",
    usbPid: USB_PID_MIDI,
    userGuideUrl: "https://halibut-electronics.github.io/HaliKey-Releases/HaliKey%20User%20Guide.pdf",
    productUrl: "https://electronics.halibut.com/product/halikey/",
    hardwareVersion: "v2.2 (MIDI+)",
    hasOled: false,
    hasAudio: false,
    hasKnobs: false,
    hasHardwareKeyer: false,
    hasPttSocket: false,
    hasOhis: false,
    hasButtons: false,
    hasTrrsSleeve: true,
    hasPlayMsg: false,
    digitalInputs: Object.freeze(["paddle-tip", "paddle-ring", "paddle-sleeve"]),
    knobInputs: Object.freeze([]),
    settings: Object.freeze([
      "wpm", "weights", "swap", "interrupt", "debounce", "timing",
      "pttkey", "pttlead", "ptthang", "breakin",
      "led", "ledbrightness",
    ]),
    defaultOverrides: Object.freeze({
      ledbrightness: 100,
    }),
  }),
  midi: Object.freeze({
    id: "midi",
    name: "HaliKey MIDI",
    shortName: "MIDI",
    tagline: "USB MIDI dongle · 2 TRS inputs + PTT on Tip · 4 messages",
    configurable: true,
    hasFirmware: true,
    chip: "RP2040",
    bootloaderDrive: "RPI-RP2",
    usbPid: USB_PID_MIDI,
    userGuideUrl: "https://halibut-electronics.github.io/HaliKey-Releases/HaliKey%20User%20Guide.pdf",
    productUrl: "https://electronics.halibut.com/product/halikey/",
    hardwareVersion: "v2.1 (MIDI)",
    hasOled: false,
    hasAudio: false,
    hasKnobs: false,
    hasHardwareKeyer: false,
    hasPttSocket: false,
    hasOhis: false,
    hasButtons: false,
    hasTrrsSleeve: false,
    hasPlayMsg: false,
    digitalInputs: Object.freeze(["paddle-tip", "paddle-ring"]),
    knobInputs: Object.freeze([]),
    settings: Object.freeze([
      "ptttip", "wpm", "weights", "swap", "interrupt", "debounce", "timing",
      "pttkey", "pttlead", "ptthang", "breakin",
      "led", "ledbrightness",
    ]),
    defaultOverrides: Object.freeze({
      ledbrightness: 100,
      ptttip: true,
    }),
  }),
  serial: Object.freeze({
    id: "serial",
    name: "HaliKey Serial",
    shortName: "Serial",
    tagline: "FTDI serial flow-control adapter · No firmware · Tip→CTS, Ring→DSR/DCD",
    configurable: false,
    hasFirmware: false,
    chip: "FTDI",
    bootloaderDrive: null,
    usbPid: null,
    userGuideUrl: "https://halibut-electronics.github.io/HaliKey-Releases/HaliKey%20User%20Guide.pdf",
    productUrl: "https://electronics.halibut.com/product/halikey/",
    hardwareVersion: "Serial / v1",
    hasOled: false,
    hasAudio: false,
    hasKnobs: false,
    hasHardwareKeyer: false,
    hasPttSocket: false,
    hasOhis: false,
    hasButtons: false,
    hasTrrsSleeve: false,
    hasPlayMsg: false,
    digitalInputs: Object.freeze(["paddle-tip", "paddle-ring"]),
    knobInputs: Object.freeze([]),
    settings: Object.freeze([]),
    defaultOverrides: Object.freeze({}),
  }),
});

export const DEVICE_IDS = Object.freeze(["pro", "midi-plus", "midi"]);
export const ALL_DEVICE_IDS = Object.freeze(["pro", "midi-plus", "midi", "serial"]);

export function getDeviceProfile(deviceId = "pro") {
  return DEVICE_PROFILES[deviceId] || DEVICE_PROFILES.pro;
}

/**
 * Parse a `?device=` query parameter value (case-insensitive, supports friendly aliases).
 * Returns "pro" | "midi-plus" | "midi" | "serial", or null if unrecognized.
 */
export function parseDeviceQueryParam(raw) {
  if (raw === null || raw === undefined) return null;
  const normalized = String(raw).trim().toLowerCase().replace(/^halikey[-_\s]?/, "");
  if (!normalized) return null;
  if (normalized === "pro" || normalized === "v3") return "pro";
  if (normalized === "midi-plus" || normalized === "midi+" || normalized === "midiplus" || normalized === "midi_plus" || normalized === "midi plus") {
    return "midi-plus";
  }
  if (normalized === "midi") return "midi";
  if (normalized === "serial" || normalized === "v1" || normalized === "ftdi") return "serial";
  return null;
}

/**
 * Infer a HaliKey device model ("pro" | "midi-plus" | "midi" | null)
 * from a WebMIDI input port's product name (e.g. "HaliKey MIDI", "HaliKey Pro").
 */
export function inferDeviceFromMidiName(portName) {
  const s = String(portName || "").trim();
  if (!/halikey/i.test(s)) return null;
  if (/pro/i.test(s)) return "pro";
  if (/midi\s*(\+|plus)/i.test(s)) return "midi-plus";
  if (/midi/i.test(s)) return "midi";
  return null;
}

/**
 * Read initial device, optional view, optional `?release=`, optional `?action=`,
 * and optional `?releaseBaseUrl=` override from a URL search string.
 */
export function resolveUrlParams(search = "") {
  const params = new URLSearchParams(String(search || ""));
  const rawDevice = params.get("device") ?? params.get("model");
  const parsedDevice = parseDeviceQueryParam(rawDevice);
  const rawView = (params.get("view") || "").trim().toLowerCase();
  const view = rawView === "simulator" || rawView === "sim"
    ? "simulator"
    : (rawView === "configurator" || rawView === "config" ? "configurator" : null);

  const rawRelease = (params.get("release") || "").trim() || null;
  const rawAction = (params.get("action") || "").trim().toLowerCase();
  const action = rawAction === "flash" || rawAction === "update" ? "flash" : null;

  let releaseBaseUrl = null;
  const rawRel = (params.get("releaseBaseUrl") || "").trim();
  if (rawRel) {
    try {
      const parsed = new URL(rawRel);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        releaseBaseUrl = parsed.href.replace(/\/+$/, "");
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  return {
    device: parsedDevice || "pro",
    hasExplicitDevice: parsedDevice !== null,
    view,
    release: rawRelease,
    action,
    releaseBaseUrl,
  };
}

export const SETTING_DEFS = Object.freeze([
  // MIDI-only setting (original 2-input HaliKey MIDI, not MIDI+ or Pro)
  { key: "ptttip", category: "keyer", label: "PTT on Tip", midiLabel: "PTT on Tip", menu: null, command: "/ptttip", type: "bool", default: true, help: "Original HaliKey MIDI only: Tip sends both Left Paddle (Note 20) and PTT (Note 31) so a parallel PTT switch works in Phone mode." },

  // Keyer & Timing
  { key: "mode", category: "keyer", label: "Keyer Mode", menu: "Keyer > Mode", command: "/mode", type: "enum", options: KEYER_MODES.map((m) => m.id), default: "b", help: "Hardware Iambic A/B, Straight Key, or Software Keyer (HaliKey MIDI compatibility)." },
  { key: "wpm", category: "keyer", label: "Character Speed", midiLabel: "Speed for Messages", menu: "Keyer > Speed", command: "/wpm", type: "int", min: 5, max: 60, unit: "WPM", default: 20, help: "Morse speed (5 to 60 WPM). On HaliKey Pro, turning the physical Speed knob overrides this; on HaliKey MIDI/MIDI+, sets stored message playback speed." },
  { key: "wordWpm", category: "keyer", label: "Farnsworth Word Speed", menu: null, command: "/wpm [char] [word]", type: "nullableInt", min: 5, max: 60, unit: "WPM", default: null, help: "Leave blank for standard timing. Set lower than character speed for Farnsworth spacing; the Speed knob preserves the ratio." },
  { key: "wpmmin", category: "keyer", label: "Speed Knob Slowest", menu: "Keyer > Speed knob min", command: "/wpmmin", type: "int", min: 5, max: 59, unit: "WPM", default: 10, help: "WPM at fully counter-clockwise Speed knob position (must be below Speed knob fastest)." },
  { key: "wpmmax", category: "keyer", label: "Speed Knob Fastest", menu: "Keyer > Speed knob max", command: "/wpmmax", type: "int", min: 6, max: 60, unit: "WPM", default: 35, help: "WPM at fully clockwise Speed knob position (must be above Speed knob slowest)." },
  { key: "weights", category: "keyer", label: "Morse Weights", midiLabel: "Weights for Messages", menu: null, command: "/weights", type: "weights", default: Object.freeze({ dah: 3, charSpace: 3, wordSpace: 7 }), help: "Lengths in dit units: dah, inter-character space, and inter-word space (standard: 3, 3, 7)." },
  { key: "swap", category: "keyer", label: "Swap Paddles", menu: "Keyer > Swap paddles", command: "/swap", type: "bool", default: false, help: "Swaps left (dit) and right (dah) paddles for left-handed operators or reversed cables." },
  { key: "amemory", category: "keyer", label: "Iambic A Memory", menu: "Keyer > Iambic A memory", command: "/amemory", type: "bool", default: true, help: "Latch the opposite element pressed during a dit/dah in Iambic A mode." },
  { key: "interrupt", category: "keyer", label: "Paddles Stop a Message", menu: "Keyer > Paddle stops msg", command: "/interrupt", type: "bool", default: true, help: "Tapping either paddle or key immediately aborts a message in flight." },
  { key: "swmsg", category: "keyer", label: "Messages in Software Keyer", menu: "Keyer > Msgs Software Keyer", command: "/swmsg", type: "bool", default: true, help: "Allow programmed messages to transmit as Note 30 (straight key) while in Software Keyer mode." },
  { key: "debounce", category: "keyer", label: "Contact Debounce", menu: null, command: "/debounce", type: "debounce", min: 0, max: 50, unit: "ms", default: "auto", help: "Switch debounce time: auto (default) or 0 to 50 ms." },
  { key: "timing", category: "keyer", label: "MoMIDI Timing", menu: null, command: "/timing", type: "bool", default: true, help: "Include inter-event millisecond timing metadata in MoMIDI output." },

  // Audio & Side-Tone (HaliKey Pro only)
  { key: "sidetone", category: "audio", label: "Local Side-Tone", menu: "Audio > Sidetone", command: "/sidetone", type: "bool", default: true, help: "Generate ~2ms hardware sidetone in Iambic and Straight Key modes. Turn off if your software generates sidetone." },
  { key: "tone", category: "audio", label: "Side-Tone Frequency", menu: "Audio > Tone", command: "/tone", type: "int", min: 10, max: 4000, menuMin: 300, menuMax: 1500, unit: "Hz", default: 600, help: "Side-tone pitch in Hz (10 to 4000 Hz via serial; 300 to 1500 Hz in OLED menu)." },
  { key: "ramp", category: "audio", label: "Side-Tone Rise/Fall Ramp", menu: "Audio > Ramp", command: "/ramp", type: "int", min: 1, max: 20, unit: "ms", default: 5, help: "Keying envelope edge shaping time to prevent key clicks (1 to 20 ms)." },
  { key: "volmode", category: "audio", label: "USB Volume Knob Mode", menu: "Audio > USB knob", command: "/volmode", type: "enum", options: VOLUME_MODES.map((v) => v.id), default: "usb", help: "'usb' adjusts computer audio independently; 'all' makes USB knob master volume with Morse relative." },

  // PTT & Break-In
  { key: "pttkey", category: "ptt", label: "Automatic PTT with Key", midiLabel: "PTT with Messages", menu: "PTT > PTT with key", command: "/pttkey", type: "bool", default: false, help: "Assert PTT (MIDI Note 31) automatically when keying (Pro) or sending stored messages (MIDI/MIDI+)." },
  { key: "pttlead", category: "ptt", label: "PTT Lead Time", menu: "PTT > Lead", command: "/pttlead", type: "int", min: 0, max: 500, unit: "ms", default: 0, help: "Delay between asserting PTT and sending key-down (0 to 500 ms)." },
  { key: "ptthang", category: "ptt", label: "PTT Hang Time", menu: "PTT > Hang", command: "/ptthang", type: "int", min: 0, max: 5000, unit: "ms", default: 250, help: "How long PTT stays engaged after the last key-up (0 to 5000 ms)." },
  { key: "breakin", category: "ptt", label: "Message Break-In", menu: "PTT > Break-in", command: "/breakin", type: "bool", default: false, help: "Allow PTT to drop during gaps longer than Hang Time while sending a stored message." },

  // Device
  { key: "led", category: "device", label: "Status & Message LEDs", midiLabel: "Status LED", menu: "Device > LEDs", command: "/led", type: "bool", default: true, help: "Enable or disable the device LED(s)." },
  { key: "ledbrightness", category: "device", label: "LED Brightness", menu: "Device > Brightness", command: "/ledbrightness", type: "int", min: 0, max: 100, unit: "%", default: 50, help: "Brightness level for the RGB LED(s) (0 to 100; default 50 on Pro, 100 on MIDI/MIDI+)." },
  { key: "menutimeout", category: "device", label: "OLED Menu Timeout", menu: "Device > Menu timeout", command: "/menutimeout", type: "int", min: 0, max: 3600, menuMin: 0, menuMax: 600, unit: "s", default: 30, help: "Seconds of inactivity before the OLED menu closes automatically (0 = never; menu allows 0 to 600 s)." },
]);

export const SETTING_MAP = Object.freeze(Object.fromEntries(SETTING_DEFS.map((d) => [d.key, d])));
export const SETTING_KEYS = Object.freeze(SETTING_DEFS.map((d) => d.key));

/**
 * Return setting definitions supported by a specific device profile, with any
 * release-schema overrides applied cleanly.
 */
export function getDeviceSettingDefs(deviceId = "pro", releaseSchema = null) {
  const profile = getDeviceProfile(deviceId);
  const schemaDev = releaseSchema?.devices?.[deviceId];
  const allowedKeys = schemaDev?.settings || profile.settings;
  const overrides = schemaDev?.settingOverrides || {};
  const defaultOverrides = { ...profile.defaultOverrides, ...(schemaDev?.defaultOverrides || {}) };

  return SETTING_DEFS
    .filter((d) => allowedKeys.includes(d.key))
    .map((d) => {
      const ov = overrides[d.key] || {};
      const label = (!profile.hasOled && d.midiLabel) ? d.midiLabel : d.label;
      const defVal = Object.prototype.hasOwnProperty.call(defaultOverrides, d.key)
        ? defaultOverrides[d.key]
        : d.default;
      return {
        ...d,
        ...ov,
        label: ov.label || label,
        menu: profile.hasOled ? (ov.menu !== undefined ? ov.menu : d.menu) : null,
        default: defVal,
      };
    });
}

export function getDeviceMappingInputs(deviceId = "pro", releaseSchema = null) {
  const profile = getDeviceProfile(deviceId);
  const schemaDev = releaseSchema?.devices?.[deviceId];
  const digitalIds = schemaDev?.digitalInputs || profile.digitalInputs;
  const knobIds = schemaDev?.knobInputs || profile.knobInputs;
  return {
    digital: DIGITAL_INPUTS.filter((i) => digitalIds.includes(i.id)),
    knobs: KNOB_INPUTS.filter((i) => knobIds.includes(i.id)),
    all: [
      ...DIGITAL_INPUTS.filter((i) => digitalIds.includes(i.id)),
      ...KNOB_INPUTS.filter((i) => knobIds.includes(i.id)),
    ],
  };
}

export function createDefaultSettings(deviceId = "pro", releaseSchema = null) {
  const defs = getDeviceSettingDefs(deviceId, releaseSchema);
  const out = {};
  for (const def of defs) {
    out[def.key] = def.type === "weights" ? { ...def.default } : def.default;
  }
  return out;
}

export function createDefaultMappings(deviceId = "pro", releaseSchema = null) {
  const { all } = getDeviceMappingInputs(deviceId, releaseSchema);
  const out = {};
  for (const inp of all) {
    out[inp.id] = inp.defaultAction;
  }
  return out;
}

export function createDefaultMessages() {
  return { "1": "", "2": "", "3": "", "4": "" };
}

export function createFactoryConfig(deviceId = "pro", releaseSchema = null) {
  return {
    device: deviceId,
    settings: createDefaultSettings(deviceId, releaseSchema),
    mappings: createDefaultMappings(deviceId, releaseSchema),
    messages: createDefaultMessages(),
  };
}

export function cloneConfig(cfg) {
  return {
    device: cfg.device || "pro",
    settings: {
      ...cfg.settings,
      ...(cfg.settings?.weights ? { weights: { ...cfg.settings.weights } } : {}),
    },
    mappings: { ...(cfg.mappings || {}) },
    messages: { ...(cfg.messages || {}) },
  };
}

export function createEmptyPreset(name = "Custom Preset", description = "", deviceId = "pro") {
  return {
    schema: PRESET_SCHEMA,
    device: deviceId,
    name,
    description,
    settings: {},
    mappings: {},
    messages: {},
  };
}

export function createFullPresetFromConfig(cfg, name = "Full Snapshot", description = "") {
  const copy = cloneConfig(cfg);
  return {
    schema: PRESET_SCHEMA,
    device: copy.device || "pro",
    name,
    description,
    settings: copy.settings,
    mappings: copy.mappings,
    messages: copy.messages,
  };
}

export function valuesEqual(a, b) {
  if (a === b) return true;
  if (a && b && typeof a === "object" && typeof b === "object") {
    return a.dah === b.dah && a.charSpace === b.charSpace && a.wordSpace === b.wordSpace;
  }
  return false;
}

export function validateSettingValue(key, value, defOverride = null) {
  const def = defOverride || SETTING_MAP[key];
  if (!def) return { ok: false, error: `Unknown setting "${key}".` };

  if (def.type === "enum") {
    if (!def.options.includes(value)) {
      return { ok: false, error: `${def.label} must be one of: ${def.options.join(", ")}.` };
    }
    return { ok: true, value };
  }

  if (def.type === "bool") {
    if (typeof value !== "boolean") {
      return { ok: false, error: `${def.label} must be true or false.` };
    }
    return { ok: true, value };
  }

  if (def.type === "int") {
    const n = Number(value);
    if (!Number.isInteger(n) || n < def.min || n > def.max) {
      return { ok: false, error: `${def.label} must be an integer from ${def.min} to ${def.max}.` };
    }
    return { ok: true, value: n };
  }

  if (def.type === "nullableInt") {
    if (value === null || value === "" || value === undefined) {
      return { ok: true, value: null };
    }
    const n = Number(value);
    if (!Number.isInteger(n) || n < def.min || n > def.max) {
      return { ok: false, error: `${def.label} must be blank or an integer from ${def.min} to ${def.max}.` };
    }
    return { ok: true, value: n };
  }

  if (def.type === "debounce") {
    if (value === "auto") return { ok: true, value: "auto" };
    const n = Number(value);
    if (!Number.isInteger(n) || n < def.min || n > def.max) {
      return { ok: false, error: `${def.label} must be "auto" or an integer from ${def.min} to ${def.max}.` };
    }
    return { ok: true, value: n };
  }

  if (def.type === "weights") {
    if (!value || typeof value !== "object") {
      return { ok: false, error: "Weights must be an object with dah, charSpace, and wordSpace." };
    }
    const dah = Number(value.dah);
    const charSpace = Number(value.charSpace);
    const wordSpace = Number(value.wordSpace);
    if (!Number.isFinite(dah) || dah < 1 || dah > 10) return { ok: false, error: "Dah weight must be between 1 and 10." };
    if (!Number.isFinite(charSpace) || charSpace < 1 || charSpace > 20) return { ok: false, error: "Character space weight must be between 1 and 20." };
    if (!Number.isFinite(wordSpace) || wordSpace < 1 || wordSpace > 30) return { ok: false, error: "Word space weight must be between 1 and 30." };
    return { ok: true, value: { dah, charSpace, wordSpace } };
  }

  return { ok: false, error: `Unsupported setting type "${def.type}".` };
}

export function validateMapping(inputId, action, deviceId = null, releaseSchema = null) {
  if (deviceId) {
    const { digital, knobs } = getDeviceMappingInputs(deviceId, releaseSchema);
    const allowedDigital = digital.map((d) => d.id);
    const allowedKnobs = knobs.map((k) => k.id);
    if (!allowedDigital.includes(inputId) && !allowedKnobs.includes(inputId)) {
      return { ok: false, error: `Input "${inputId}" is not available on ${getDeviceProfile(deviceId).name}.` };
    }
  }
  if (DIGITAL_INPUT_IDS.includes(inputId)) {
    if (!DIGITAL_ACTION_IDS.includes(action)) {
      return { ok: false, error: `Invalid action "${action}" for digital input "${inputId}".` };
    }
    return { ok: true, value: action };
  }
  if (KNOB_INPUT_IDS.includes(inputId)) {
    if (!KNOB_ACTION_IDS.includes(action)) {
      return { ok: false, error: `Invalid action "${action}" for knob "${inputId}".` };
    }
    return { ok: true, value: action };
  }
  return { ok: false, error: `Unknown mappable input "${inputId}".` };
}

export function validatePreset(raw, baseline = null, releaseSchema = null) {
  const errors = [];
  if (!raw || typeof raw !== "object") {
    return { ok: false, errors: ["Preset must be a JSON object."], preset: null };
  }
  if (raw.schema !== PRESET_SCHEMA && raw.schema !== LEGACY_PRESET_SCHEMA) {
    return {
      ok: false,
      errors: [`Unsupported preset schema "${raw.schema}". Expected "${PRESET_SCHEMA}".`],
      preset: null,
    };
  }
  const device = raw.device && DEVICE_IDS.includes(raw.device)
    ? raw.device
    : (baseline?.device || "pro");
  const profile = getDeviceProfile(device);
  const deviceDefs = Object.fromEntries(getDeviceSettingDefs(device, releaseSchema).map((d) => [d.key, d]));

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) errors.push("Preset name is required.");
  const description = typeof raw.description === "string" ? raw.description.trim() : "";

  const settings = {};
  if (raw.settings !== undefined) {
    if (!raw.settings || typeof raw.settings !== "object" || Array.isArray(raw.settings)) {
      errors.push("Preset settings must be an object.");
    } else {
      for (const [k, v] of Object.entries(raw.settings)) {
        const def = deviceDefs[k];
        if (!def) {
          errors.push(`Setting "${k}" is not supported on ${profile.name}.`);
          continue;
        }
        const res = validateSettingValue(k, v, def);
        if (!res.ok) errors.push(res.error);
        else settings[k] = res.value;
      }
    }
  }

  if (deviceDefs.wpmmin && deviceDefs.wpmmax) {
    const effMin = settings.wpmmin ?? baseline?.settings?.wpmmin ?? deviceDefs.wpmmin.default;
    const effMax = settings.wpmmax ?? baseline?.settings?.wpmmax ?? deviceDefs.wpmmax.default;
    if (effMin >= effMax) {
      errors.push(`Speed knob slowest (${effMin} WPM) must be below Speed knob fastest (${effMax} WPM).`);
    }
  }

  if (deviceDefs.wordWpm) {
    const effCharWpm = settings.wpm ?? baseline?.settings?.wpm ?? deviceDefs.wpm.default;
    if (settings.wordWpm !== undefined && settings.wordWpm !== null && settings.wordWpm > effCharWpm) {
      errors.push(`Farnsworth word speed (${settings.wordWpm} WPM) cannot exceed character speed (${effCharWpm} WPM).`);
    }
  }

  const mappings = {};
  if (raw.mappings !== undefined) {
    if (!raw.mappings || typeof raw.mappings !== "object" || Array.isArray(raw.mappings)) {
      errors.push("Preset mappings must be an object.");
    } else {
      for (const [inp, act] of Object.entries(raw.mappings)) {
        const res = validateMapping(inp, act, device, releaseSchema);
        if (!res.ok) errors.push(res.error);
        else mappings[inp] = res.value;
      }
    }
  }

  const messages = {};
  if (raw.messages !== undefined) {
    if (!raw.messages || typeof raw.messages !== "object" || Array.isArray(raw.messages)) {
      errors.push("Preset messages must be an object.");
    } else {
      for (const [slot, text] of Object.entries(raw.messages)) {
        if (!MESSAGE_SLOTS.includes(String(slot))) {
          errors.push(`Invalid message slot "${slot}". Expected 1–4.`);
        } else if (typeof text !== "string") {
          errors.push(`Message ${slot} must be a string.`);
        } else if (text.length > 256) {
          errors.push(`Message ${slot} exceeds 256 characters.`);
        } else {
          messages[String(slot)] = text.replace(/[\r\n]+/g, " ").trim();
        }
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, preset: null };
  }
  return {
    ok: true,
    errors: [],
    preset: {
      schema: PRESET_SCHEMA,
      device,
      ...(raw.firmwareVersion ? { firmwareVersion: String(raw.firmwareVersion) } : {}),
      name,
      description,
      settings,
      mappings,
      messages,
    },
  };
}

export function countIncludedItems(preset) {
  return (
    Object.keys(preset?.settings || {}).length +
    Object.keys(preset?.mappings || {}).length +
    Object.keys(preset?.messages || {}).length
  );
}

/**
 * Filter a preset or config down to keys supported by `deviceId`.
 */
export function filterPresetForDevice(preset, deviceId, releaseSchema = null) {
  const defs = new Set(getDeviceSettingDefs(deviceId, releaseSchema).map((d) => d.key));
  const inputs = new Set(getDeviceMappingInputs(deviceId, releaseSchema).all.map((i) => i.id));
  const settings = {};
  for (const [k, v] of Object.entries(preset?.settings || {})) {
    if (defs.has(k)) settings[k] = k === "weights" ? { ...v } : v;
  }
  const mappings = {};
  for (const [inp, act] of Object.entries(preset?.mappings || {})) {
    if (inputs.has(inp)) mappings[inp] = act;
  }
  return {
    schema: PRESET_SCHEMA,
    device: deviceId,
    name: preset?.name || "Custom Preset",
    description: preset?.description || "",
    settings,
    mappings,
    messages: { ...(preset?.messages || {}) },
  };
}

export function resolveEffectiveConfig(preset, base = null, releaseSchema = null) {
  const deviceId = preset?.device || base?.device || "pro";
  const effective = cloneConfig(base || createFactoryConfig(deviceId, releaseSchema));
  effective.device = deviceId;
  const allowedSettings = new Set(getDeviceSettingDefs(deviceId, releaseSchema).map((d) => d.key));
  const allowedInputs = new Set(getDeviceMappingInputs(deviceId, releaseSchema).all.map((i) => i.id));

  for (const [k, v] of Object.entries(preset?.settings || {})) {
    if (allowedSettings.has(k)) {
      effective.settings[k] = k === "weights" ? { ...v } : v;
    }
  }
  for (const [inp, act] of Object.entries(preset?.mappings || {})) {
    if (allowedInputs.has(inp)) {
      effective.mappings[inp] = act;
    }
  }
  for (const [slot, text] of Object.entries(preset?.messages || {})) {
    if (MESSAGE_SLOTS.includes(slot)) {
      effective.messages[slot] = text;
    }
  }
  return effective;
}

export function formatSettingValue(key, value) {
  const def = SETTING_MAP[key];
  if (!def) return String(value);
  if (key === "mode") {
    return KEYER_MODES.find((m) => m.id === value)?.label ?? String(value);
  }
  if (key === "volmode") {
    return value === "all" ? "All (Master + Relative)" : "USB only (Independent)";
  }
  if (def.type === "bool") return value ? "On" : "Off";
  if (key === "wordWpm") return value === null ? "Same as character speed" : `${value} WPM (Farnsworth)`;
  if (key === "weights") return `${value.dah}, ${value.charSpace}, ${value.wordSpace}`;
  if (key === "debounce") return value === "auto" ? "Auto" : `${value} ms`;
  if (key === "menutimeout" && value === 0) return "0 s (Never)";
  return def.unit ? `${value} ${def.unit}` : String(value);
}

export function formatActionLabel(inputId, actionId) {
  const list = KNOB_INPUT_IDS.includes(inputId) ? KNOB_ACTIONS : DIGITAL_ACTIONS;
  return list.find((a) => a.id === actionId)?.label ?? actionId;
}

export function labelForInput(inputId) {
  return ALL_MAPPING_INPUTS.find((i) => i.id === inputId)?.label ?? inputId;
}

/**
 * Compute hardware-aware warnings for potentially surprising combinations.
 */
export function collectConfigWarnings(effective) {
  const warnings = [];
  const profile = getDeviceProfile(effective.device || "pro");

  if (profile.hasTrrsSleeve && effective.mappings["paddle-sleeve"] && effective.mappings["paddle-sleeve"] !== "none") {
    warnings.push({
      id: "paddle-sleeve-trs",
      severity: "warning",
      title: `Paddles Sleeve is mapped (${formatActionLabel("paddle-sleeve", effective.mappings["paddle-sleeve"])})`,
      detail: `A standard 3.5mm TRS plug shorts Sleeve to Ring 2 (ground). Use a TRRS plug or CTIA headset splitter, or keep the TRS plug inserted at power-on so ${profile.name} disables Sleeve automatically — never hot-plug a TRS plug after boot.`,
    });
  }
  if (profile.hasPttSocket && effective.mappings["ptt-sleeve"] && effective.mappings["ptt-sleeve"] !== "none") {
    warnings.push({
      id: "ptt-sleeve-trs",
      severity: "warning",
      title: `PTT Sleeve is mapped (${formatActionLabel("ptt-sleeve", effective.mappings["ptt-sleeve"])})`,
      detail: "A standard 3.5mm TS or TRS plug shorts Sleeve to ground. Use a TRRS plug or CTIA splitter on the PTT socket.",
    });
  }
  if (profile.hasPttSocket && effective.mappings["ptt-ring"] && effective.mappings["ptt-ring"] !== "none") {
    warnings.push({
      id: "ptt-ring-ts",
      severity: "info",
      title: `PTT Ring is mapped (${formatActionLabel("ptt-ring", effective.mappings["ptt-ring"])})`,
      detail: "A mono TS plug shorts Ring 1 to ground; use a TRS or TRRS plug when using PTT Ring.",
    });
  }
  if (profile.id === "midi" && effective.settings.ptttip) {
    warnings.push({
      id: "midi-ptttip-active",
      severity: "info",
      title: "PTT on Tip is enabled (/ptttip on)",
      detail: "On original HaliKey MIDI, pressing Tip sends both Left Paddle (Note 20) and PTT (Note 31) so a parallel PTT switch works in Phone mode. Turn off /ptttip if your software treats Note 31 as PTT during CW.",
    });
  }
  if (profile.hasAudio && effective.settings.mode === "sw" && effective.settings.sidetone) {
    warnings.push({
      id: "sw-sidetone",
      severity: "info",
      title: "Software Keyer mode does not generate local side-tone",
      detail: "In Software Keyer mode your computer software must generate side-tone (except when using /playmsg for local message preview).",
    });
  }
  if (profile.hasOled && effective.settings.tone !== undefined && (effective.settings.tone < 300 || effective.settings.tone > 1500)) {
    warnings.push({
      id: "tone-outside-menu",
      severity: "info",
      title: `Side-tone ${effective.settings.tone} Hz is outside the OLED menu range (300–1500 Hz)`,
      detail: "Valid over serial (/tone accepts 10–4000 Hz), though adjusting Tone from the OLED menu will clamp back into 300–1500 Hz.",
    });
  }
  return warnings;
}
