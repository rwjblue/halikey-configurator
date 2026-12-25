/**
 * Behavioral Virtual HaliKey firmware engine supporting:
 * - HaliKey Pro (RP2350, v3.0 — hardware iambic keyer, OLED, 4 buttons, 3 knobs, 11 inputs, audio mixer)
 * - HaliKey MIDI+ (RP2040, v2.2 — 3 TRRS inputs, 4 stored CW messages, single RGB LED, TRS boot-short check)
 * - HaliKey MIDI (RP2040, v2.1 — 2 TRS inputs, /ptttip on/off, 4 stored CW messages, single RGB LED)
 * - Legacy pre-rewrite HaliKey MIDI firmware simulation ("legacy-midi") for testing versioned detection
 *
 * Pure DOM-free module (runnable in Node tests and browser).
 */

import {
  DEFAULT_FIRMWARE_VERSION,
  DIGITAL_INPUT_IDS,
  KEYER_MODES,
  KNOB_INPUT_IDS,
  MESSAGE_MAX_LENGTH,
  MESSAGE_SLOTS,
  cloneConfig,
  createDefaultMappings,
  createFactoryConfig,
  getDeviceMappingInputs,
  getDeviceProfile,
  getDeviceSettingDefs,
  validateMapping,
  validateSettingValue,
} from "../model.ts";
import { parseBoolToken, serializeDumpScript } from "../cli_protocol.ts";
import { buildMessageTimeline, computeMorseTiming } from "./morse.ts";

export const MENU_TREE = Object.freeze([
  {
    id: "keyer",
    label: "Keyer",
    items: [
      { key: "mode", label: "Mode", type: "enum", options: ["b", "a", "sw", "straight"] },
      { key: "wpm", label: "Speed", type: "int", min: 5, max: 60, step: 1, unit: "wpm" },
      { key: "wpmmin", label: "Speed knob min", type: "int", min: 5, max: 59, step: 1, unit: "wpm" },
      { key: "wpmmax", label: "Speed knob max", type: "int", min: 6, max: 60, step: 1, unit: "wpm" },
      { key: "swap", label: "Swap paddles", type: "bool" },
      { key: "amemory", label: "Iambic A memory", type: "bool" },
      { key: "interrupt", label: "Paddle stops msg", type: "bool" },
      { key: "swmsg", label: "Msgs Software Keyer", type: "bool" },
    ],
  },
  {
    id: "audio",
    label: "Audio",
    items: [
      { key: "tone", label: "Tone", type: "int", min: 300, max: 1500, step: 25, unit: "Hz" },
      { key: "sidetone", label: "Sidetone", type: "bool" },
      { key: "ramp", label: "Ramp", type: "int", min: 1, max: 20, step: 1, unit: "ms" },
      { key: "volmode", label: "USB knob", type: "enum", options: ["usb", "all"] },
    ],
  },
  {
    id: "ptt",
    label: "PTT",
    items: [
      { key: "pttkey", label: "PTT with key", type: "bool" },
      { key: "pttlead", label: "Lead", type: "int", min: 0, max: 500, step: 5, unit: "ms" },
      { key: "ptthang", label: "Hang", type: "int", min: 0, max: 5000, step: 25, unit: "ms" },
      { key: "breakin", label: "Break-in", type: "bool" },
    ],
  },
  {
    id: "device",
    label: "Device",
    items: [
      { key: "led", label: "LEDs", type: "bool" },
      { key: "ledbrightness", label: "Brightness", type: "int", min: 0, max: 100, step: 5, unit: "%" },
      { key: "menutimeout", label: "Menu timeout", type: "int", min: 0, max: 600, step: 5, unit: "s" },
      { key: "__save__", label: "Save now", type: "action" },
    ],
  },
]);

const AUTO_SAVE_DELAY_MS = 15000;
const BOOT_ID_MS = 5000;
const DISABLED_BANNER_MS = 60000;
const MENU_HOLD_MS = 1000;

export class VirtualHaliKeyPro {
  deviceModel: any;
  firmwareVersion: any;
  buildHash: any;
  deviceId: any;
  pendingDeviceId: any;
  savedConfig: any;
  config: any;
  plugs: any;
  pressedInputs: any;
  disabledInputs: any;
  knobs: any;
  knobControlsSpeed: any;
  now: any;
  bootTime: any;
  dirty: any;
  lastChangeTime: any;
  purpleUntil: any;
  keyer: any;
  playback: any;
  msgLedFlash: any;
  autoPttUntil: any;
  pttAsserted: any;
  pttAssertedAt: any;
  midiState: any;
  sidetoneActive: any;
  lastMidiEventTime: any;
  midiLog: any;
  midiEventSeq: any;
  consoleLog: any;
  menu: any;
  hold14Start: any;
  hold14Triggered: any;
  _farnsworthRatio: number | null;
  _listeners: any;

  constructor({
    now = 0,
    deviceId = "7K3Q",
    deviceModel = "pro",
    firmwareVersion = DEFAULT_FIRMWARE_VERSION,
    config = null,
  } = {}) {
    this.deviceModel = getDeviceProfile(deviceModel).id;
    this.firmwareVersion = firmwareVersion;
    this.buildHash = "sim30f1";
    this.deviceId = deviceId;
    this.pendingDeviceId = deviceId;

    this.savedConfig = config ? cloneConfig(config) : createFactoryConfig(this.deviceModel);
    this.savedConfig.device = this.deviceModel;
    this.config = cloneConfig(this.savedConfig);

    this.plugs = { paddles: "trs", ptt: "ts" };
    this.pressedInputs = Object.fromEntries(DIGITAL_INPUT_IDS.map((id) => [id, false]));
    this.disabledInputs = new Set();

    this.knobs = {
      "usb-knob": 0.72,
      "morse-knob": 0.55,
      "speed-knob": 0.4,
    };
    this.knobControlsSpeed = false;

    this.now = now;
    this.bootTime = now;
    this.dirty = false;
    this.lastChangeTime = null;
    this.purpleUntil = 0;

    this.keyer = {
      phase: "idle",
      element: null,
      phaseEnd: 0,
      latched: null,
      squeezeSeen: false,
      keyDown: false,
    };

    this.playback = null;
    this.msgLedFlash = { "1": null, "2": null, "3": null, "4": null };

    this.autoPttUntil = 0;
    this.pttAsserted = false;
    this.pttAssertedAt = 0;
    this.midiState = { dit: false, dah: false, straight: false, ptt: false };
    this.sidetoneActive = false;
    this.lastMidiEventTime = now;
    this.midiLog = [];
    this.midiEventSeq = 0;
    this.consoleLog = [];

    this.menu = {
      open: false,
      level: 0,
      catIndex: 0,
      itemIndex: 0,
      lastActivity: now,
    };
    this.hold14Start = null;
    this.hold14Triggered = false;
    this._farnsworthRatio = null;

    this._listeners = new Set();
    this.boot(now);
  }

  get profile() {
    return getDeviceProfile(this.deviceModel);
  }

  get hardwareVersion() {
    return `${this.profile.hardwareVersion} (Virtual)`;
  }

  setDeviceModel(deviceModel, { now = this.now, firmwareVersion = null, config = null } = {}) {
    const nextModel = getDeviceProfile(deviceModel).id;
    this.deviceModel = nextModel;
    if (firmwareVersion) this.firmwareVersion = firmwareVersion;
    else if (nextModel !== "midi" && this.firmwareVersion === "legacy-midi") {
      this.firmwareVersion = DEFAULT_FIRMWARE_VERSION;
    }
    this.savedConfig = config ? cloneConfig(config) : createFactoryConfig(nextModel);
    this.savedConfig.device = nextModel;
    this.pressedInputs = Object.fromEntries(DIGITAL_INPUT_IDS.map((id) => [id, false]));
    this.midiLog = [];
    this.midiEventSeq = 0;
    this.boot(now);
    this._emit("model");
  }

  setFirmwareVersion(version, now = this.now) {
    this.firmwareVersion = version || DEFAULT_FIRMWARE_VERSION;
    this.boot(now);
    this._emit("model");
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(event = "state") {
    for (const fn of this._listeners) fn(event, this);
  }

  _logConsole(text) {
    this.consoleLog.push({ time: this.now, text });
    if (this.consoleLog.length > 200) this.consoleLog.shift();
  }

  boot(now = this.now) {
    this.now = now;
    this.bootTime = now;
    this.deviceId = this.pendingDeviceId;
    this.config = cloneConfig(this.savedConfig);
    this.dirty = false;
    this.lastChangeTime = null;
    this.knobControlsSpeed = false;
    this.playback = null;
    this.keyer = { phase: "idle", element: null, phaseEnd: 0, latched: null, squeezeSeen: false, keyDown: false };
    this.autoPttUntil = 0;
    this.menu.open = false;
    this.hold14Start = null;
    this.hold14Triggered = false;

    // Boot-time TRS/TS short detection (Pro & MIDI+ only — original MIDI has no Sleeve input)
    this.disabledInputs.clear();
    if (this.profile.hasTrrsSleeve) {
      const shortedAtBoot: Set<string> = this._plugShortedInputs();
      const allowed = new Set<string>(this.profile.digitalInputs);
      for (const inp of shortedAtBoot) {
        if (!allowed.has(inp)) continue;
        if (inp.endsWith("-ring") || inp.endsWith("-sleeve")) {
          this.disabledInputs.add(inp);
          const mapped = this.config.mappings[inp];
          if (mapped && mapped !== "none") {
            let msg = `Boot check: disabled shorted input ${inp} (mapped to ${mapped}).`;
            if (inp === "paddle-sleeve" && mapped === "ptt") {
              msg += " This is expected if you are only using paddles on the Paddles port.";
            }
            this._logConsole(msg);
          }
        }
      }
    }

    this._syncOutputs(now);
    this._emit("boot");
  }

  _plugShortedInputs(): Set<string> {
    const shorted = new Set<string>();
    if (this.profile.hasTrrsSleeve) {
      if (this.plugs.paddles === "trs") shorted.add("paddle-sleeve");
      if (this.plugs.paddles === "ts") {
        shorted.add("paddle-ring");
        shorted.add("paddle-sleeve");
      }
    }
    if (this.profile.hasPttSocket) {
      if (this.plugs.ptt === "trs") shorted.add("ptt-sleeve");
      if (this.plugs.ptt === "ts") {
        shorted.add("ptt-ring");
        shorted.add("ptt-sleeve");
      }
    }
    return shorted;
  }

  setPlug(socket, plugType) {
    if (socket !== "paddles" && socket !== "ptt") return;
    if (!["trrs", "trs", "ts", "unplugged"].includes(plugType)) return;
    this.plugs[socket] = plugType;
    this.step(this.now);
    this._emit("plug");
  }

  setInput(inputId, active, now = this.now) {
    if (!this.profile.digitalInputs.includes(inputId)) return;
    const prev = this.pressedInputs[inputId];
    this.pressedInputs[inputId] = Boolean(active);
    if (prev !== this.pressedInputs[inputId]) {
      this._onInputEdge(inputId, this.pressedInputs[inputId], now);
    }
    this.step(now);
  }

  toggleMenu(now = this.now) {
    if (!this.profile.hasOled) return;
    this.now = now;
    if (this.menu.open) {
      this.menu.open = false;
    } else {
      this.menu.open = true;
      this.menu.level = 0;
      this.menu.catIndex = 0;
      this.menu.itemIndex = 0;
      this.menu.lastActivity = now;
    }
    this._emit("menu");
  }

  setKnob(knobId, normalizedValue, now = this.now) {
    if (!this.profile.hasKnobs || !KNOB_INPUT_IDS.includes(knobId)) return;
    this.now = now;
    const clamped = Math.max(0, Math.min(1, Number(normalizedValue)));
    const changed = Math.abs(this.knobs[knobId] - clamped) > 0.0005;
    this.knobs[knobId] = clamped;
    if (!changed) return;

    const action = this.config.mappings[knobId];
    if (action === "speed") {
      this.knobControlsSpeed = true;
      const min = this.config.settings.wpmmin;
      const max = this.config.settings.wpmmax;
      const newWpm = Math.round(min + clamped * (max - min));
      if (newWpm !== this.config.settings.wpm) {
        const oldChar = this.config.settings.wpm;
        const oldWord = this.config.settings.wordWpm;
        this.config.settings.wpm = newWpm;
        if (oldWord !== null && oldWord !== undefined && oldChar > 0) {
          if (this._farnsworthRatio === null || this._farnsworthRatio === undefined) {
            this._farnsworthRatio = oldWord / oldChar;
          }
          const scaled = Math.max(5, Math.min(newWpm, Math.round(newWpm * this._farnsworthRatio)));
          this.config.settings.wordWpm = scaled;
        } else {
          this._farnsworthRatio = null;
        }
        this._markDirty(now);
      }
    }
    this._emit("knob");
  }

  getAudioMixGains() {
    if (!this.profile.hasAudio) {
      return { rxGain: 0, sidetoneGain: 0.45 };
    }
    let usbVal = 0.72;
    let morseVal = 0.55;
    for (const k of KNOB_INPUT_IDS) {
      if (this.config.mappings[k] === "usb-volume") usbVal = this.knobs[k];
      if (this.config.mappings[k] === "morse-volume") morseVal = this.knobs[k];
    }
    if (this.config.settings.volmode === "all") {
      return { rxGain: usbVal, sidetoneGain: usbVal * morseVal };
    }
    return { rxGain: usbVal, sidetoneGain: morseVal };
  }

  _markDirty(now = this.now) {
    this.dirty = true;
    this.lastChangeTime = now;
  }

  saveNow(now = this.now) {
    this.now = now;
    this.savedConfig = cloneConfig(this.config);
    this.dirty = false;
    this.lastChangeTime = null;
    this.purpleUntil = now + 900;
    this._emit("save");
  }

  _effectiveInputActive(inputId) {
    if (!this.profile.digitalInputs.includes(inputId)) return false;
    if (this.disabledInputs.has(inputId)) return false;
    const shorted = this._plugShortedInputs();
    return Boolean(this.pressedInputs[inputId] || shorted.has(inputId));
  }

  _resolveActions() {
    const actions = {
      "left-paddle": false,
      "right-paddle": false,
      "straight-key": false,
      ptt: false,
      msg1: false,
      msg2: false,
      msg3: false,
      msg4: false,
    };
    for (const inp of this.profile.digitalInputs) {
      if (this.profile.hasOled && this.menu.open && inp.startsWith("button-")) continue;
      if (!this._effectiveInputActive(inp)) continue;
      const act = this.config.mappings[inp];
      if (act && act !== "none" && Object.prototype.hasOwnProperty.call(actions, act)) {
        actions[act] = true;
      }
      // Original HaliKey MIDI: /ptttip on asserts PTT whenever Tip is pressed!
      if (this.deviceModel === "midi" && inp === "paddle-tip" && this.config.settings.ptttip) {
        actions.ptt = true;
      }
    }
    return actions;
  }

  _onInputEdge(inputId, active, now) {
    this.now = now;

    if (this.profile.hasOled && (inputId === "button-1" || inputId === "button-4")) {
      if (this.pressedInputs["button-1"] && this.pressedInputs["button-4"]) {
        this.hold14Start = now;
        this.hold14Triggered = false;
        return;
      } else {
        this.hold14Start = null;
        if (this.hold14Triggered) {
          this.hold14Triggered = false;
          return;
        }
      }
    }

    if (this.profile.hasOled && this.menu.open && active && inputId.startsWith("button-")) {
      this._handleMenuButton(inputId, now);
      return;
    }

    if (!active) return;
    if (this.disabledInputs.has(inputId)) return;

    const act = this.config.mappings[inputId];
    if (act === "msg1" || act === "msg2" || act === "msg3" || act === "msg4") {
      const slot = act.slice(3);
      this.startMessage(slot, { localOnly: false, now });
    } else if (
      this.playback &&
      this.config.settings.interrupt &&
      (act === "left-paddle" || act === "right-paddle" || act === "straight-key")
    ) {
      this.stopMessage(now);
    }
  }

  _handleMenuButton(buttonId, now) {
    this.menu.lastActivity = now;
    const cat = MENU_TREE[this.menu.catIndex];
    const item = cat.items[this.menu.itemIndex];

    if (this.menu.level === 0) {
      if (buttonId === "button-1") { this.menu.open = false; }
      else if (buttonId === "button-2") { this.menu.catIndex = (this.menu.catIndex + 1) % MENU_TREE.length; }
      else if (buttonId === "button-3") { this.menu.catIndex = (this.menu.catIndex + MENU_TREE.length - 1) % MENU_TREE.length; }
      else if (buttonId === "button-4") { this.menu.level = 1; this.menu.itemIndex = 0; }
    } else if (this.menu.level === 1) {
      if (buttonId === "button-1") { this.menu.level = 0; }
      else if (buttonId === "button-2") { this.menu.itemIndex = (this.menu.itemIndex + 1) % cat.items.length; }
      else if (buttonId === "button-3") { this.menu.itemIndex = (this.menu.itemIndex + cat.items.length - 1) % cat.items.length; }
      else if (buttonId === "button-4") {
        if (item.type === "action" && item.key === "__save__") {
          this.saveNow(now);
          this.menu.open = false;
        } else if (item.type === "bool") {
          this.config.settings[item.key] = !this.config.settings[item.key];
          this._markDirty(now);
        } else {
          this.menu.level = 2;
        }
      }
    } else if (this.menu.level === 2) {
      if (buttonId === "button-1" || buttonId === "button-4") {
        this.menu.level = 1;
      } else if (buttonId === "button-2" || buttonId === "button-3") {
        const dir = buttonId === "button-3" ? 1 : -1;
        this._adjustMenuItem(item, dir, now);
      }
    }
    this._emit("menu");
  }

  _adjustMenuItem(item, dir, now) {
    const s = this.config.settings;
    if (item.type === "enum") {
      const idx = item.options.indexOf(s[item.key]);
      const next = (idx + dir + item.options.length) % item.options.length;
      s[item.key] = item.options[next];
      this._markDirty(now);
      return;
    }
    if (item.type === "int") {
      let min = item.min;
      let max = item.max;
      if (item.key === "wpmmin") max = Math.min(max, s.wpmmax - 1);
      if (item.key === "wpmmax") min = Math.max(min, s.wpmmin + 1);
      const cur = s[item.key];
      const clamped = Math.max(min, Math.min(max, cur + dir * item.step));
      s[item.key] = clamped;
      if (item.key === "wpm") {
        this.knobControlsSpeed = false;
        if (s.wordWpm !== null && s.wordWpm > clamped) s.wordWpm = clamped;
      }
      this._markDirty(now);
    }
  }

  startMessage(slot, { localOnly = false, now = this.now } = {}) {
    this.now = now;
    if (this.firmwareVersion === "legacy-midi") return false;
    if (localOnly && !this.profile.hasPlayMsg) return false;
    const key = String(slot);
    if (!MESSAGE_SLOTS.includes(key)) return false;
    const text = (this.config.messages[key] || "").trim();
    if (!text) {
      this.msgLedFlash[key] = { color: "red", until: now + 1000 };
      this._emit("msg");
      return false;
    }
    if (!localOnly && this.profile.hasHardwareKeyer && this.config.settings.mode === "sw" && !this.config.settings.swmsg) {
      return false;
    }
    const timeline = buildMessageTimeline(text, this.config.settings);
    if (timeline.length === 0) return false;
    const leadMs = (!localOnly && this.config.settings.pttkey && !this.pttAsserted)
      ? Math.max(0, Number(this.config.settings.pttlead) || 0)
      : 0;
    const fullTimeline = leadMs > 0
      ? [{ on: false, durationMs: leadMs, charIndex: 0, leadIn: true }, ...timeline]
      : timeline;

    this.playback = {
      slot: key,
      text,
      localOnly,
      timeline: fullTimeline,
      index: 0,
      segEnd: now + fullTimeline[0].durationMs,
      charIndex: 0,
    };
    this._syncOutputs(now);
    this._emit("msg");
    return true;
  }

  stopMessage(now = this.now) {
    if (!this.playback) return;
    this.playback = null;
    this._syncOutputs(now);
    this._emit("msg");
  }

  step(now) {
    this.now = now;

    if (this.profile.hasOled) {
      if (this.hold14Start !== null && !this.hold14Triggered && now - this.hold14Start >= MENU_HOLD_MS) {
        this.hold14Triggered = true;
        this.toggleMenu(now);
      }
      const timeoutSec = this.config.settings.menutimeout;
      if (this.menu.open && timeoutSec > 0 && now - this.menu.lastActivity >= timeoutSec * 1000) {
        this.menu.open = false;
        this._emit("menu");
      }
    }

    if (this.dirty && this.lastChangeTime !== null && now - this.lastChangeTime >= AUTO_SAVE_DELAY_MS) {
      this.saveNow(now);
    }

    let msgKeyDown = false;
    if (this.playback) {
      while (this.playback && now >= this.playback.segEnd) {
        this.playback.index++;
        if (this.playback.index >= this.playback.timeline.length) {
          const finishedSlot = this.playback.slot;
          this.playback = null;
          this.msgLedFlash[finishedSlot] = { color: "green", until: now + 1000 };
          this._emit("msg");
          break;
        }
        const seg = this.playback.timeline[this.playback.index];
        this.playback.segEnd += seg.durationMs;
        this.playback.charIndex = seg.charIndex;
      }
      if (this.playback) {
        msgKeyDown = this.playback.timeline[this.playback.index].on;
      }
    }

    const actions = this._resolveActions();
    const ditPressed = this.config.settings.swap ? actions["right-paddle"] : actions["left-paddle"];
    const dahPressed = this.config.settings.swap ? actions["left-paddle"] : actions["right-paddle"];
    const straightPressed = actions["straight-key"];
    const mode = this.profile.hasHardwareKeyer ? this.config.settings.mode : "sw";
    const timing = computeMorseTiming(this.config.settings);

    if (mode === "a" || mode === "b") {
      const k = this.keyer;
      if (k.phase === "element") {
        if (ditPressed && dahPressed) k.squeezeSeen = true;
        const opp = k.element === "dit" ? "dah" : "dit";
        const oppDown = opp === "dit" ? ditPressed : dahPressed;
        if (oppDown && (mode === "b" || this.config.settings.amemory)) k.latched = opp;
        if (now >= k.phaseEnd) {
          k.phase = "space";
          k.phaseEnd = now + timing.intraMs;
          k.keyDown = false;
        }
      }
      if (k.phase === "space") {
        if (ditPressed && dahPressed) k.squeezeSeen = true;
        const opp = k.element === "dit" ? "dah" : "dit";
        const oppDown = opp === "dit" ? ditPressed : dahPressed;
        if (oppDown && (mode === "b" || this.config.settings.amemory)) k.latched = opp;
        if (now >= k.phaseEnd) {
          let nextEl = null;
          if (k.latched) nextEl = k.latched;
          else if (mode === "b" && k.squeezeSeen) nextEl = k.element === "dit" ? "dah" : "dit";
          else if (ditPressed && dahPressed) nextEl = k.element === "dit" ? "dah" : "dit";
          else if (ditPressed) nextEl = "dit";
          else if (dahPressed) nextEl = "dah";

          if (nextEl) {
            k.phase = "element";
            k.element = nextEl;
            k.phaseEnd = now + (nextEl === "dah" ? timing.dahMs : timing.ditMs);
            k.latched = null;
            k.squeezeSeen = ditPressed && dahPressed;
            k.keyDown = true;
          } else {
            k.phase = "idle";
            k.element = null;
            k.latched = null;
            k.squeezeSeen = false;
            k.keyDown = false;
          }
        }
      }
      if (k.phase === "idle" && !this.playback) {
        if (ditPressed || dahPressed) {
          const el = ditPressed ? "dit" : "dah";
          k.phase = "element";
          k.element = el;
          k.phaseEnd = now + (el === "dah" ? timing.dahMs : timing.ditMs);
          k.latched = null;
          k.squeezeSeen = ditPressed && dahPressed;
          k.keyDown = true;
        }
      }
    } else {
      this.keyer.phase = "idle";
      this.keyer.keyDown = false;
    }

    this._syncOutputs(now, { actions, ditPressed, dahPressed, straightPressed, msgKeyDown });
  }

  _syncOutputs(now, ctx = null) {
    const actions = ctx?.actions ?? this._resolveActions();
    const ditPressed = ctx?.ditPressed ?? (this.config.settings.swap ? actions["right-paddle"] : actions["left-paddle"]);
    const dahPressed = ctx?.dahPressed ?? (this.config.settings.swap ? actions["left-paddle"] : actions["right-paddle"]);
    const straightPressed = ctx?.straightPressed ?? actions["straight-key"];
    const msgKeyDown = ctx?.msgKeyDown ?? false;
    const mode = this.profile.hasHardwareKeyer ? this.config.settings.mode : "sw";
    const s = this.config.settings;

    const msgLocalOnly = Boolean(this.playback?.localOnly);
    const msgTransmitting = Boolean(this.playback && !msgLocalOnly);

    let txStraight = false;
    let localSidetone = false;

    if (mode === "a" || mode === "b") {
      const liveKey = this.keyer.keyDown || straightPressed;
      txStraight = Boolean(liveKey || (msgTransmitting && msgKeyDown));
      localSidetone = Boolean(s.sidetone && (liveKey || (this.playback && msgKeyDown)));
    } else if (mode === "straight") {
      const liveKey = straightPressed || actions["left-paddle"];
      txStraight = Boolean(liveKey || (msgTransmitting && msgKeyDown));
      localSidetone = Boolean(s.sidetone && (liveKey || (this.playback && msgKeyDown)));
    } else {
      // Software Keyer (Pro in sw mode, or HaliKey MIDI / MIDI+)
      txStraight = Boolean(straightPressed || (msgTransmitting && msgKeyDown));
      localSidetone = Boolean(msgLocalOnly && msgKeyDown);
    }

    // Automatic PTT & Break-In (Pro: all hardware keying + msgs; MIDI/MIDI+: messages!)
    let autoPttWanted = false;
    const autoPttAllowed = s.pttkey && (mode !== "sw" || msgTransmitting);
    const inPttLeadIn = Boolean(msgTransmitting && this.playback?.timeline?.[this.playback.index]?.leadIn);
    if (autoPttAllowed) {
      if (txStraight) {
        autoPttWanted = true;
        this.autoPttUntil = now + (s.ptthang ?? 250);
      }
      if (msgTransmitting && (!s.breakin || inPttLeadIn)) {
        autoPttWanted = true;
        this.autoPttUntil = Math.max(this.autoPttUntil, now + (s.ptthang ?? 250));
      } else if (now < this.autoPttUntil) {
        autoPttWanted = true;
      }
    } else if (s.pttkey && now < this.autoPttUntil) {
      autoPttWanted = true;
    }

    const wantPtt = Boolean(actions.ptt || autoPttWanted);
    if (wantPtt && !this.pttAsserted) {
      this.pttAsserted = true;
      this.pttAssertedAt = now;
    } else if (!wantPtt && this.pttAsserted) {
      this.pttAsserted = false;
    }

    let delayedStraight = txStraight;
    const leadMs = s.pttlead ?? 0;
    if (txStraight && autoPttAllowed && leadMs > 0 && now - this.pttAssertedAt < leadMs) {
      delayedStraight = false;
    }

    const wantMidi = {
      dit: mode === "sw" ? Boolean(ditPressed) : false,
      dah: mode === "sw" ? Boolean(dahPressed) : false,
      straight: Boolean(delayedStraight),
      ptt: this.pttAsserted,
    };

    const noteMap = { dit: 20, dah: 21, straight: 30, ptt: 31 };
    for (const key of ["ptt", "dit", "dah", "straight"]) {
      if (wantMidi[key] !== this.midiState[key]) {
        const pressed = wantMidi[key];
        this.midiState[key] = pressed;
        const deltaMs = Math.max(0, Math.round(now - this.lastMidiEventTime));
        this.lastMidiEventTime = now;
        this.midiLog.push({
          seq: ++this.midiEventSeq,
          time: now,
          note: noteMap[key],
          role: key,
          on: pressed,
          deltaMs: s.timing ? deltaMs : null,
        });
        if (this.midiLog.length > 250) this.midiLog.shift();
        this._emit("midi");
      }
    }

    if (localSidetone !== this.sidetoneActive) {
      this.sidetoneActive = localSidetone;
      this._emit("sidetone");
    }
  }

  getOledState() {
    if (!this.profile.hasOled) return null;
    const s = this.config.settings;
    const sinceBoot = this.now - this.bootTime;

    if (this.menu.open) {
      const cat = MENU_TREE[this.menu.catIndex];
      const item = cat.items[this.menu.itemIndex];
      if (this.menu.level === 0) {
        return { mode: "menu", topLeft: "MENU", bottomLeft: `> ${cat.label}`, right: `${this.menu.catIndex + 1}/${MENU_TREE.length}` };
      }
      if (this.menu.level === 1) {
        const valText = item.type === "action" ? "[OK]" : this._menuValueShort(item);
        return { mode: "menu", topLeft: cat.label, bottomLeft: `> ${item.label}`, right: valText };
      }
      return { mode: "menu-edit", topLeft: item.label, bottomLeft: `[ ${this._menuValueShort(item)} ]`, right: "↑↓" };
    }

    if (sinceBoot < BOOT_ID_MS) {
      return {
        mode: "boot",
        topLeft: `ID: ${this.deviceId}`,
        bottomLeft: KEYER_MODES.find((m) => m.id === s.mode)?.oledLabel ?? s.mode,
        right: String(s.wpm),
      };
    }

    const disabledMapped = [...this.disabledInputs].filter((inp) => this.config.mappings[inp] !== "none");
    if (disabledMapped.length > 0 && sinceBoot < DISABLED_BANNER_MS && !this.playback) {
      return { mode: "warning", topLeft: "Inputs disabled:", bottomLeft: disabledMapped.join(", "), right: String(s.wpm) };
    }

    if (this.playback) {
      const windowStart = Math.max(0, this.playback.charIndex - 2);
      const slice = this.playback.text.slice(windowStart, windowStart + 14).toUpperCase();
      return {
        mode: "sending",
        topLeft: slice || `MSG ${this.playback.slot}`,
        bottomLeft: this.playback.localOnly ? `Play Msg ${this.playback.slot}` : (KEYER_MODES.find((m) => m.id === s.mode)?.oledLabel ?? s.mode),
        right: String(s.wpm),
      };
    }

    return {
      mode: "idle",
      topLeft: "HaliKey Pro",
      bottomLeft: KEYER_MODES.find((m) => m.id === s.mode)?.oledLabel ?? s.mode,
      right: String(s.wpm),
    };
  }

  _menuValueShort(item) {
    const val = this.config.settings[item.key];
    if (item.type === "bool") return val ? "On" : "Off";
    if (item.key === "mode") return KEYER_MODES.find((m) => m.id === val)?.oledLabel ?? val;
    if (item.key === "volmode") return val === "all" ? "All" : "USB";
    return item.unit ? `${val}${item.unit}` : String(val);
  }

  getLedState() {
    const s = this.config.settings;
    const enabled = s.led && (s.ledbrightness ?? 100) > 0;
    const brightness = enabled ? (s.ledbrightness ?? 100) / 100 : 0;

    let statusColor = "off";
    const sinceBoot = this.now - this.bootTime;
    if (enabled) {
      if (sinceBoot < 300) statusColor = "red";
      else if (sinceBoot < 600) statusColor = "green";
      else if (sinceBoot < 900) statusColor = "blue";
      else if (this.now < this.purpleUntil) statusColor = "purple";
      else {
        let r = 0, g = 0, b = 0;
        if (this.midiState.straight) { r = 255; g = 210; }
        if (this.midiState.dit) { r = 255; }
        if (this.midiState.dah) { g = 255; }
        if (this.midiState.ptt) { b = 255; }
        if (r || g || b) statusColor = `rgb(${r}, ${g}, ${b})`;
      }
    }

    const msgs = {};
    for (const slot of MESSAGE_SLOTS) {
      if (!enabled || !this.profile.hasButtons) {
        msgs[slot] = "off";
        continue;
      }
      if (this.playback && this.playback.slot === slot) {
        msgs[slot] = "yellow";
        continue;
      }
      const flash = this.msgLedFlash[slot];
      if (flash && this.now < flash.until) {
        msgs[slot] = flash.color;
        continue;
      }
      msgs[slot] = (this.config.messages[slot] || "").trim() ? "blue" : "off";
    }

    return {
      brightness,
      status: statusColor,
      msgs,
      ohisGreen: this.profile.hasOhis,
      ohisYellow: this.profile.hasOhis && Boolean(this.midiState.straight || this.midiState.dit || this.midiState.dah),
    };
  }

  execCommand(rawLine, now = this.now) {
    this.now = now;
    const line = String(rawLine ?? "").trim();
    if (!line) return "";
    if (!line.startsWith("/")) {
      return `Error: commands must start with "/". Type /help for a list.`;
    }

    const firstSpace = line.search(/\s/);
    const cmd = (firstSpace === -1 ? line : line.slice(0, firstSpace)).toLowerCase();
    const rest = firstSpace === -1 ? "" : line.slice(firstSpace).trim();
    const args = rest ? rest.split(/\s+/) : [];
    const s = this.config.settings;

    // Simulate original pre-rewrite HaliKey MIDI firmware
    if (this.firmwareVersion === "original-midi" || this.firmwareVersion === "legacy-midi") {
      if (cmd === "/show") {
        return [
          "Built: Mar 23 2026 18:59:31  Hash: 4841597",
          `LEDs:     ${s.led ? "On" : "Off"}`,
          "MIDI:     On",
          `Timing:   ${s.timing ? "On" : "Off"}`,
          "Serial:   On",
          `PTT:      ${s.ptttip ? "On" : "Off"}`,
          "DEBUG:    Off",
        ].join("\n");
      }
      if (cmd === "/help") {
        return "Original HaliKey MIDI firmware (pre-2026-12). Use the Firmware Updater (halibut-electronics.github.io/HaliKey-Releases/flasher/) for unified /dump, /map, and /msg support.";
      }
      return `Error: "${cmd}" requires unified HaliKey firmware (2026-12-21.0 or newer).`;
    }

    const supportedSettings = new Set(getDeviceSettingDefs(this.deviceModel).map((d) => d.key));
    const requireSetting = (key) => {
      if (!supportedSettings.has(key)) {
        return `Error: "${cmd}" is not supported on ${this.profile.name}.`;
      }
      return null;
    };

    const handleBool = (key, label) => {
      const err = requireSetting(key);
      if (err) return err;
      if (args.length === 0) {
        s[key] = !s[key];
      } else {
        const b = parseBoolToken(args[0]);
        if (b === null) return `Error: expected on/off for ${cmd}.`;
        s[key] = b;
      }
      this._markDirty(now);
      this._emit("config");
      return `${label}: ${s[key] ? "On" : "Off"}`;
    };

    const handleInt = (key, label, unit = "") => {
      const err = requireSetting(key);
      if (err) return err;
      if (args.length === 0) return `${label}: ${s[key]}${unit ? " " + unit : ""}`;
      const res = validateSettingValue(key, Number(args[0]));
      if (!res.ok) return `Error: ${res.error}`;
      if (key === "wpmmin" && res.value >= s.wpmmax) {
        return `Error: Speed knob min (${res.value}) must be below max (${s.wpmmax}).`;
      }
      if (key === "wpmmax" && res.value <= s.wpmmin) {
        return `Error: Speed knob max (${res.value}) must be above min (${s.wpmmin}).`;
      }
      s[key] = res.value;
      this._markDirty(now);
      this._emit("config");
      return `${label}: ${s[key]}${unit ? " " + unit : ""}`;
    };

    switch (cmd) {
      case "/help": {
        const cmds = getDeviceSettingDefs(this.deviceModel).map((d) => d.command);
        return [
          `${this.profile.name} Serial Console Commands:`,
          "  /show, /status, /dump, /save, /wipe, /reboot, /reset, /bootsel, /id [XXXX]",
          "  Settings: " + [...new Set(cmds)].join(", "),
          "  Inputs & Messages: /map, /msg, /sendmsg" + (this.profile.hasPlayMsg ? ", /playmsg" : ""),
        ].join("\n");
      }

      case "/status": {
        const lines = [
          "status_begin",
          `firmware=${this.firmwareVersion}`,
          `device=${this.deviceModel}`,
          `id=${this.deviceId}`,
          `mode=${this.profile.hasHardwareKeyer ? s.mode : "sw"}`,
          `wpm=${s.wpm}`,
          `word_wpm=${s.wordWpm ?? s.wpm}`,
          `ptt=${this.pttAsserted ? 1 : 0}`,
          `key=${this.midiState.straight ? 1 : 0}`,
          `dirty=${this.dirty ? 1 : 0}`,
          "status_end",
        ];
        return lines.join("\n");
      }

      case "/show": {
        const disabled = [...this.disabledInputs];
        const headerName = this.deviceModel === "pro" ? "HaliKey Pro" : "HaliKey MIDI";
        const lines = [
          `${headerName} firmware ${this.firmwareVersion}`,
          `Hardware: ${this.hardwareVersion}  Device ID: ${this.deviceId}`,
        ];
        if (this.deviceModel === "pro") {
          lines.push(`Mode: ${KEYER_MODES.find((m) => m.id === s.mode)?.label ?? s.mode}`);
          lines.push(`Speed: ${s.wpm} wpm${s.wordWpm ? ` (Farnsworth ${s.wordWpm} wpm)` : ""}  Knob: ${s.wpmmin}-${s.wpmmax} wpm`);
          lines.push(`Tone: ${s.tone} Hz  Sidetone: ${s.sidetone ? "On" : "Off"}  Ramp: ${s.ramp} ms  VolMode: ${s.volmode}`);
          lines.push(`Audio: 48000 Hz, ~2.1 ms latency, 0 underruns`);
        } else {
          if (this.deviceModel === "midi") lines.push(`PTT on Tip: ${s.ptttip ? "On" : "Off"}`);
          lines.push(`Message Speed: ${s.wpm} wpm`);
        }
        lines.push(`Weights: ${s.weights.dah} ${s.weights.charSpace} ${s.weights.wordSpace}`);
        lines.push(`PTT key: ${s.pttkey ? "On" : "Off"}  Lead: ${s.pttlead} ms  Hang: ${s.ptthang} ms  Break-in: ${s.breakin ? "On" : "Off"}`);
        lines.push(`LEDs: ${s.led ? "On" : "Off"} (${s.ledbrightness}%)  Debounce: ${s.debounce}  MoMIDI timing: ${s.timing ? "On" : "Off"}  Debug: ${s.debug ? "On" : "Off"}`);
        if (this.profile.hasTrrsSleeve) {
          lines.push(`Inputs disabled: ${disabled.length ? disabled.join(", ") : "None"}`);
        }
        lines.push(`Unsaved changes: ${this.dirty ? "Yes" : "No"}`);
        return lines.join("\n");
      }

      case "/dump":
        return serializeDumpScript(this.config, { deviceId: this.deviceModel });

      case "/save":
        this.saveNow(now);
        return "Settings saved.";

      case "/wipe":
        this.savedConfig = createFactoryConfig(this.deviceModel);
        this.boot(now);
        return "Factory defaults restored. Rebooting...";

      case "/reboot":
      case "/reset":
        this.boot(now);
        return `Rebooting ${this.profile.name}...`;

      case "/id": {
        if (args.length === 0) return `Device ID: ${this.deviceId}`;
        const nextId = args[0].toUpperCase();
        if (!/^[A-Z0-9]{4}$/.test(nextId)) return "Error: Device ID must be 4 alphanumeric characters.";
        this.pendingDeviceId = nextId;
        this._emit("config");
        return `Device ID will be ${nextId} after next restart.`;
      }

      case "/mode": {
        const err = requireSetting("mode");
        if (err) return err;
        if (args.length === 0) return `Mode: ${s.mode}`;
        const res = validateSettingValue("mode", args[0].toLowerCase());
        if (!res.ok) return `Error: ${res.error}`;
        s.mode = res.value;
        this._markDirty(now);
        this._emit("config");
        return `Mode: ${s.mode}`;
      }

      case "/wpm": {
        if (args.length === 0) {
          return s.wordWpm ? `Speed: ${s.wpm} ${s.wordWpm} wpm` : `Speed: ${s.wpm} wpm`;
        }
        const resC = validateSettingValue("wpm", Number(args[0]));
        if (!resC.ok) return `Error: ${resC.error}`;
        let wordWpm = null;
        if (args.length >= 2 && supportedSettings.has("wordWpm")) {
          const resW = validateSettingValue("wordWpm", Number(args[1]));
          if (!resW.ok) return `Error: ${resW.error}`;
          if (resW.value > resC.value) return "Error: word speed cannot exceed character speed.";
          wordWpm = resW.value === resC.value ? null : resW.value;
        }
        s.wpm = resC.value;
        if (supportedSettings.has("wordWpm")) {
          s.wordWpm = wordWpm;
          this._farnsworthRatio = wordWpm !== null ? wordWpm / resC.value : null;
        }
        this.knobControlsSpeed = false;
        this._markDirty(now);
        this._emit("config");
        return wordWpm ? `Speed: ${s.wpm} ${wordWpm} wpm` : `Speed: ${s.wpm} wpm`;
      }

      case "/wpmmin": return handleInt("wpmmin", "Speed knob min", "wpm");
      case "/wpmmax": return handleInt("wpmmax", "Speed knob max", "wpm");
      case "/tone": return handleInt("tone", "Tone", "Hz");
      case "/ramp": return handleInt("ramp", "Ramp", "ms");
      case "/pttlead": return handleInt("pttlead", "PTT lead", "ms");
      case "/ptthang": return handleInt("ptthang", "PTT hang", "ms");
      case "/ledbrightness": return handleInt("ledbrightness", "LED brightness", "%");
      case "/menutimeout": return handleInt("menutimeout", "Menu timeout", "s");

      case "/weights": {
        if (args.length === 0) return `Weights: ${s.weights.dah} ${s.weights.charSpace} ${s.weights.wordSpace}`;
        if (args.length < 3) return "Error: usage /weights [dah] [charSpace] [wordSpace]";
        const res = validateSettingValue("weights", {
          dah: Number(args[0]),
          charSpace: Number(args[1]),
          wordSpace: Number(args[2]),
        });
        if (!res.ok) return `Error: ${res.error}`;
        s.weights = res.value;
        this._markDirty(now);
        this._emit("config");
        return `Weights: ${s.weights.dah} ${s.weights.charSpace} ${s.weights.wordSpace}`;
      }

      case "/volmode": {
        const err = requireSetting("volmode");
        if (err) return err;
        if (args.length === 0) return `USB knob mode: ${s.volmode}`;
        const res = validateSettingValue("volmode", args[0].toLowerCase());
        if (!res.ok) return `Error: ${res.error}`;
        s.volmode = res.value;
        this._markDirty(now);
        this._emit("config");
        return `USB knob mode: ${s.volmode}`;
      }

      case "/debounce": {
        if (args.length === 0) return `Debounce: ${s.debounce}`;
        const tok = args[0].toLowerCase();
        const res = validateSettingValue("debounce", tok === "auto" ? "auto" : Number(tok));
        if (!res.ok) return `Error: ${res.error}`;
        s.debounce = res.value;
        this._markDirty(now);
        this._emit("config");
        return `Debounce: ${s.debounce}`;
      }

      case "/ptttip": return handleBool("ptttip", "PTT on Tip");
      case "/swap": return handleBool("swap", "Swap paddles");
      case "/amemory": return handleBool("amemory", "Iambic A memory");
      case "/interrupt": return handleBool("interrupt", "Paddle stops msg");
      case "/swmsg": return handleBool("swmsg", "Msgs Software Keyer");
      case "/sidetone": return handleBool("sidetone", "Sidetone");
      case "/pttkey": return handleBool("pttkey", "PTT with key");
      case "/breakin": return handleBool("breakin", "Break-in");
      case "/led": return handleBool("led", "LEDs");
      case "/timing": return handleBool("timing", "MoMIDI timing");
      case "/debug": return handleBool("debug", "Debug logging");

      case "/map": {
        const { all } = getDeviceMappingInputs(this.deviceModel);
        if (args.length === 0) {
          return all.map((i) => `${i.id.padEnd(14)} ${this.config.mappings[i.id]}`).join("\n");
        }
        if (args.length === 1 && args[0].toLowerCase() === "defaults") {
          this.config.mappings = createDefaultMappings(this.deviceModel);
          this._markDirty(now);
          this._emit("config");
          return "Mappings reset to defaults.";
        }
        if (args.length < 2) return "Error: usage /map [input] [action] or /map defaults";
        const inp = args[0].toLowerCase();
        const act = args[1].toLowerCase();
        const res = validateMapping(inp, act, this.deviceModel);
        if (!res.ok) return `Error: ${res.error}`;
        this.config.mappings[inp] = res.value;
        this._markDirty(now);
        this._emit("config");
        return `Mapped ${inp} -> ${res.value}`;
      }

      case "/msg": {
        if (args.length === 0) {
          return MESSAGE_SLOTS.map((slot) => `Msg ${slot}: ${this.config.messages[slot] || "(empty)"}`).join("\n");
        }
        const slot = args[0];
        if (!MESSAGE_SLOTS.includes(slot)) return `Error: message slot must be 1 to 4.`;
        if (args.length === 1) return `Msg ${slot}: ${this.config.messages[slot] || "(empty)"}`;
        const idx = rest.indexOf(slot);
        let body = rest.slice(idx + slot.length).trim();
        if (body === '""' || body === "''") body = "";
        else if (body.length >= 2 && ((body.startsWith('"') && body.endsWith('"')) || (body.startsWith("'") && body.endsWith("'")))) {
          body = body.slice(1, -1);
        }
        let warning = "";
        if (body.length > MESSAGE_MAX_LENGTH) {
          body = body.slice(0, MESSAGE_MAX_LENGTH);
          warning = `WARNING: message truncated to ${MESSAGE_MAX_LENGTH} characters\n`;
        }
        this.config.messages[slot] = body;
        this.msgLedFlash[slot] = { color: "red", until: now + 3000 };
        this._markDirty(now);
        this._emit("config");
        return warning + (body ? `Msg ${slot} set: ${body}` : `Msg ${slot} cleared.`);
      }

      case "/sendmsg": {
        const slot = args[0];
        if (!MESSAGE_SLOTS.includes(slot)) return "Error: usage /sendmsg [1-4]";
        const ok = this.startMessage(slot, { localOnly: false, now });
        return ok ? `Sending Msg ${slot}...` : `Msg ${slot} is empty or disabled in current mode.`;
      }

      case "/playmsg": {
        if (!this.profile.hasPlayMsg) {
          return `Error: /playmsg is only supported on HaliKey Pro (no headphone output on ${this.profile.name}).`;
        }
        const slot = args[0];
        if (!MESSAGE_SLOTS.includes(slot)) return "Error: usage /playmsg [1-4]";
        const ok = this.startMessage(slot, { localOnly: true, now });
        return ok ? `Playing Msg ${slot} locally...` : `Msg ${slot} is empty.`;
      }

      default:
        return `Error: unknown command "${cmd}". Type /help for a list.`;
    }
  }
}

export const VirtualHaliKey = VirtualHaliKeyPro;
