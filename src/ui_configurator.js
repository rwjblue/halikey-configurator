/**
 * Configurator & Presets controller for HaliKey Pro, HaliKey MIDI+, and HaliKey MIDI
 * (inspired by FT-891 Open Firmware presets, styled for Halibut Electronics).
 */

import {
  DIGITAL_ACTIONS,
  KEYER_MODES,
  KNOB_ACTIONS,
  KNOB_INPUT_IDS,
  MESSAGE_SLOTS,
  PRESET_MAX_BYTES,
  VOLUME_MODES,
  collectConfigWarnings,
  countIncludedItems,
  createDefaultMappings,
  createEmptyPreset,
  createFactoryConfig,
  createFullPresetFromConfig,
  filterPresetForDevice,
  getDeviceMappingInputs,
  getDeviceProfile,
  getDeviceSettingDefs,
  resolveEffectiveConfig,
  validatePreset,
  valuesEqual,
} from "./model.js";
import {
  computeDiff,
  parseDumpText,
  serializeDumpScript,
} from "./cli_protocol.js";
import { getBuiltinPresetsForDevice } from "./presets_builtin.js";
import { COMMON_PROSIGNS, encodeMorseDisplay, estimateMessageDurationMs } from "./sim/morse.js";
import { createHardwarePanel } from "./panel_svg.js";
import { renderTrrsDiagrams } from "./trrs_diagram.js";
import {
  VirtualTransport,
  WebSerialTransport,
  getAuthorizedHaliKeyPorts,
  isWebSerialSupported,
} from "./transport.js";
import {
  DEFAULT_UF2_URL,
  fetchUf2Binary,
  isFlasherSupported,
  pickAndEnterBootselStandalone,
  pickBootloaderDrive,
  supportsBootselCommand,
  validateUf2ForChip,
  writeUf2ToDrive,
} from "./flasher.js";

const STORAGE_PREFIX = "halikey-preset-v1:";
const LEGACY_STORAGE_PREFIX = "halikey-pro-preset-v1:";
const FLASHER_URL = "https://halibut-electronics.github.io/HaliKey-Releases/flasher/";

const $ = (id) => document.getElementById(id);

function clonePreset(p) {
  return JSON.parse(JSON.stringify(p));
}

function downloadText(filename, text, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function slugify(name) {
  return (name || "halikey-preset")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "halikey-preset";
}

export function initConfigurator({
  virtualDevice,
  audioEngine,
  releaseRegistry,
  getActiveDevice,
  getActiveRelease,
  getCurrentView,
  onDeviceChange,
  onSwitchView,
  onConnectionChange,
}) {
  const initialDevice = getActiveDevice?.() || "pro";
  const initialDraftDevice = initialDevice === "serial" ? "pro" : initialDevice;

  // Per-device draft cache so switching Pro <-> MIDI never destroys unsaved edits
  const draftsByDevice = {};
  function makeInitialDraftFor(devId) {
    const first = clonePreset(getBuiltinPresetsForDevice(devId)[0]);
    delete first.id;
    return { draft: first, dirty: false, origin: "factory", partialMode: false };
  }
  draftsByDevice[initialDraftDevice] = makeInitialDraftFor(initialDraftDevice);

  let draft = draftsByDevice[initialDraftDevice].draft;
  let draftDirty = false;
  let draftOrigin = "factory"; // "factory" | "starter" | "saved" | "imported" | "edited" | "device"
  let partialMode = false;
  let authorizedPort = null;

  let transport = null;
  let deviceConfig = null;
  let deviceShowInfo = null;
  let rawShowText = "";
  let rawDumpText = "";
  let parseWarnings = [];
  let busy = false;
  let focusedInputId = null;

  let mountedPanelDevice = null;
  let panel = null;
  let serialPanelMounted = false;

  function saveCurrentDraftSlot() {
    const dev = draft?.device;
    if (dev && dev !== "serial") {
      draftsByDevice[dev] = { draft, dirty: draftDirty, origin: draftOrigin, partialMode };
    }
  }

  function setPartialMode(enabled) {
    partialMode = Boolean(enabled);
    const chk = $("chk-partial-preset-mode");
    if (chk) chk.checked = partialMode;
    const sec = $("configurable-device-sections");
    if (sec) sec.classList.toggle("hide-partial-checks", !partialMode);
  }

  function inferPartialMode(preset, deviceId) {
    const totalPossible =
      getDeviceSettingDefs(deviceId, activeReleaseSchema()).length +
      getDeviceMappingInputs(deviceId, activeReleaseSchema()).all.length +
      MESSAGE_SLOTS.length;
    const count = countIncludedItems(preset);
    return count < totalPossible;
  }

  function activeDeviceId() {
    return getActiveDevice?.() || "pro";
  }

  function activeProfile() {
    return getDeviceProfile(activeDeviceId());
  }

  function activeReleaseEntry() {
    return getActiveRelease?.() || null;
  }

  function activeReleaseSchema() {
    return activeReleaseEntry()?.schema || null;
  }

  function activeSettingDefs() {
    return getDeviceSettingDefs(activeDeviceId(), activeReleaseSchema());
  }

  function activeMappingInputs() {
    return getDeviceMappingInputs(activeDeviceId(), activeReleaseSchema());
  }

  function ensurePanel(deviceId) {
    if (mountedPanelDevice === deviceId && panel) return;
    mountedPanelDevice = deviceId;
    panel = createHardwarePanel($("config-panel-mount"), {
      deviceModel: deviceId,
      mode: "configurator",
      onSelect: (target) => {
        if (target === "keyer") {
          $("sec-keyer").scrollIntoView({ behavior: "smooth" });
        } else if (target === "audio" && !$("sec-audio").hidden) {
          $("sec-audio").scrollIntoView({ behavior: "smooth" });
        } else if (target === "device") {
          $("sec-device").scrollIntoView({ behavior: "smooth" });
        } else if (target === "connection") {
          $("connection-section").scrollIntoView({ behavior: "smooth" });
        } else {
          focusedInputId = target;
          $("sec-mapping").scrollIntoView({ behavior: "smooth" });
          if (KNOB_INPUT_IDS.includes(target)) {
            const det = document.querySelector(".knob-map-details");
            if (det) det.open = true;
          }
          render();
          setTimeout(() => {
            focusedInputId = null;
            render();
          }, 1800);
        }
      },
    });
  }

  // WebSerial feature notice & authorized port 1-click reconnect check
  if (!isWebSerialSupported()) {
    $("btn-connect-usb").disabled = true;
    $("btn-launch-connect-usb").disabled = true;
    $("btn-workspace-serial-connect").disabled = true;
    $("launch-browser-note").hidden = false;
    $("launch-usb-opts").hidden = true;
    $("webserial-support-note").textContent = "(requires Chrome/Edge on desktop)";
  } else {
    $("webserial-support-note").textContent = "(Chrome/Edge ready)";
  }

  async function refreshAuthorizedPort() {
    const ports = await getAuthorizedHaliKeyPorts();
    authorizedPort = ports[0] || null;
    const showReconnect = Boolean(authorizedPort && !transport?.connected);
    $("btn-launch-reconnect").hidden = !showReconnect;
    $("btn-reconnect-usb").hidden = !showReconnect;
  }
  refreshAuthorizedPort();
  if (isWebSerialSupported()) {
    navigator.serial.addEventListener?.("connect", refreshAuthorizedPort);
    navigator.serial.addEventListener?.("disconnect", refreshAuthorizedPort);
  }

  function refreshBuiltinSelect(deviceId) {
    const builtinSelect = $("select-builtin");
    builtinSelect.textContent = "";
    for (const p of getBuiltinPresetsForDevice(deviceId)) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      builtinSelect.append(opt);
    }
  }

  function setConnStatus(msg, err = "") {
    $("conn-status").textContent = msg;
    $("conn-error").textContent = err;
    if ($("launch-conn-status")) $("launch-conn-status").textContent = msg;
    if ($("launch-conn-error")) $("launch-conn-error").textContent = err;
  }

  function setPresetStatus(msg, err = "") {
    $("preset-status").textContent = msg;
    $("preset-error").textContent = err;
  }

  function appendConsoleLog(dir, text) {
    const log = $("console-log");
    const span = document.createElement("span");
    span.className = dir === "tx" ? "log-tx" : dir === "rx" ? "log-rx" : "log-sys";
    const prefix = dir === "tx" ? "> " : dir === "sys" ? "# " : "";
    span.textContent = `${prefix}${text}\n`;
    log.append(span);
    log.scrollTop = log.scrollHeight;
  }

  function makeStorageKey(device, name) {
    return `${STORAGE_PREFIX}${device}:${name}`;
  }

  function listSavedPresets() {
    const items = [];
    const seen = new Set();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith(STORAGE_PREFIX) || k.startsWith(LEGACY_STORAGE_PREFIX)) {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || "{}");
          const device = parsed.device || "pro";
          const fallbackName = k.startsWith(STORAGE_PREFIX)
            ? k.slice(STORAGE_PREFIX.length)
            : k.slice(LEGACY_STORAGE_PREFIX.length);
          const name = (typeof parsed.name === "string" && parsed.name.trim()) ? parsed.name.trim() : fallbackName;
          const dedupe = `${device}:${name}`;
          if (seen.has(dedupe)) continue;
          seen.add(dedupe);
          items.push({
            storageKey: k,
            id: k,
            name,
            device,
            itemCount: countIncludedItems(parsed),
          });
        } catch {
          // Ignore corrupted entries
        }
      }
    }
    return items.sort((a, b) => a.name.localeCompare(b.name) || a.device.localeCompare(b.device));
  }

  function renderLaunchpadSavedShelf(entries) {
    const shelf = $("launchpad-saved-shelf");
    const list = $("launchpad-saved-list");
    if (!shelf || !list) return;
    list.textContent = "";
    if (!entries || entries.length === 0) {
      shelf.hidden = true;
      return;
    }
    shelf.hidden = false;
    for (const item of entries) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "saved-jump-chip";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = item.name;
      const badge = document.createElement("span");
      badge.className = "chip-model";
      badge.textContent = `${getDeviceProfile(item.device).shortName} · ${item.itemCount}`;
      btn.append(nameSpan, badge);
      btn.addEventListener("click", () => openSavedPresetByKey(item.storageKey, { enterWorkspace: true }));
      list.append(btn);
    }
  }

  function refreshSavedSelect(selectStorageKey = null) {
    const sel = $("select-saved");
    const prev = selectStorageKey ?? sel.value;
    sel.textContent = "";
    const entries = listSavedPresets();
    renderLaunchpadSavedShelf(entries);
    if (entries.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "(No presets saved yet)";
      sel.append(opt);
      $("btn-open-saved").disabled = true;
      $("btn-delete-saved").disabled = true;
      return;
    }
    for (const item of entries) {
      const opt = document.createElement("option");
      opt.value = item.storageKey;
      const devLabel = getDeviceProfile(item.device).shortName;
      opt.textContent = `${item.name} [${devLabel} · ${item.itemCount}]`;
      sel.append(opt);
    }
    if (entries.some((e) => e.storageKey === prev)) sel.value = prev;
    $("btn-open-saved").disabled = false;
    $("btn-delete-saved").disabled = false;
  }

  function openSavedPresetByKey(storageKey, { enterWorkspace = false } = {}) {
    if (!storageKey) return;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      setPresetStatus("", "Saved preset JSON is corrupted.");
      return;
    }
    const targetDevice = parsed.device || "pro";
    const check = validatePreset(parsed, createFactoryConfig(targetDevice));
    if (!check.ok) { setPresetStatus("", check.errors.join(" ")); return; }

    saveCurrentDraftSlot();
    if (check.preset.device !== activeDeviceId() && transport?.kind !== "webserial") {
      onDeviceChange?.({ deviceModel: check.preset.device, enterWorkspace });
      refreshBuiltinSelect(check.preset.device);
    } else if (enterWorkspace) {
      onDeviceChange?.({ enterWorkspace: true });
    }
    const effectiveDev = activeDeviceId() === "serial" ? check.preset.device : activeDeviceId();
    draft = check.preset.device === effectiveDev
      ? check.preset
      : filterPresetForDevice(check.preset, effectiveDev, activeReleaseSchema());
    draftDirty = false;
    draftOrigin = "saved";
    setPartialMode(inferPartialMode(draft, effectiveDev));
    saveCurrentDraftSlot();
    setPresetStatus(`Opened saved preset "${draft.name}".`);
    render();
  }

  function getBaseConfig() {
    if (deviceConfig && deviceConfig.device === activeDeviceId()) {
      return deviceConfig;
    }
    return createFactoryConfig(activeDeviceId(), activeReleaseSchema());
  }

  function getEffectiveConfig() {
    return resolveEffectiveConfig(
      { ...draft, device: activeDeviceId() },
      getBaseConfig(),
      activeReleaseSchema(),
    );
  }

  function markDraftModified(msg = "") {
    draftDirty = true;
    draftOrigin = "edited";
    saveCurrentDraftSlot();
    if (msg) setPresetStatus(msg);
    render();
  }

  function includeSetting(key, value) {
    draft.settings[key] = key === "weights" ? { ...value } : value;
    markDraftModified();
  }

  function omitSetting(key) {
    delete draft.settings[key];
    markDraftModified();
  }

  function includeMapping(inputId, action) {
    draft.mappings[inputId] = action;
    markDraftModified();
  }

  function omitMapping(inputId) {
    delete draft.mappings[inputId];
    markDraftModified();
  }

  function includeMessage(slot, text) {
    draft.messages[slot] = text;
    markDraftModified();
  }

  function omitMessage(slot) {
    delete draft.messages[slot];
    markDraftModified();
  }

  // --- Adaptive Device Chrome ---
  function renderDeviceChrome() {
    const profile = activeProfile();
    const isSerial = !profile.hasFirmware;

    $("serial-reference-view").hidden = !isSerial;
    $("configurable-device-sections").hidden = isSerial;

    if (isSerial) {
      $("config-page-heading").textContent = "HaliKey Serial Reference & Wiring Guide";
      $("config-page-intro-lead").textContent = "HaliKey Serial uses FTDI hardware flow-control lines (CTS, DSR, DCD) with no firmware to configure —";
      $("config-page-intro-tail").textContent = "see the TRS pinout and software setup below, or test CTS / DSR / DCD signals in the";
      $("link-user-guide").href = profile.userGuideUrl;
      $("link-user-guide").textContent = "HaliKey User Guide (PDF) ↗";
      $("link-product-page").href = profile.productUrl;
      $("link-product-page").textContent = "HaliKey Product Page ↗";
      if (!serialPanelMounted) {
        serialPanelMounted = true;
        createHardwarePanel($("serial-panel-mount"), {
          deviceModel: "serial",
          mode: "configurator",
          onSelect: (target) => {
            if (target === "serial-wiring") $("sec-serial-wiring").scrollIntoView({ behavior: "smooth" });
            if (target === "serial-software") $("sec-serial-software").scrollIntoView({ behavior: "smooth" });
          },
        });
        renderTrrsDiagrams($("serial-wiring-mount"), {}, { deviceModel: "serial" });
      }
      return;
    }

    ensurePanel(profile.id);

    $("config-page-heading").textContent = `${profile.name} Configurator`;
    $("config-page-intro-lead").textContent = profile.id === "pro"
      ? "Plan input remappings, keyer timing, audio mixing, PTT break-in, and CW messages offline —"
      : profile.id === "midi-plus"
        ? "Plan 3.5mm TRRS input remappings (including CTIA headset splitter PTT), stored CW message timing, and PTT break-in offline —"
        : "Plan 3.5mm TRS input remappings, /ptttip parallel PTT, stored CW message timing, and PTT break-in offline —";
    $("config-page-intro-tail").innerHTML = "save presets locally, share as JSON or native <code>/dump</code> scripts, or connect over USB Serial (Chrome/Edge) or to the built-in";
    $("btn-include-keyer").textContent = profile.hasHardwareKeyer ? "Include all Keyer" : "Include all Timing";
    $("link-user-guide").href = profile.userGuideUrl;
    $("link-user-guide").textContent = profile.id === "pro" ? "Pro User Guide (PDF) ↗" : "MIDI User Guide (PDF) ↗";
    $("link-product-page").href = profile.productUrl;
    $("link-product-page").textContent = `${profile.shortName} Product Page ↗`;

    if (profile.id === "pro") {
      $("hw-preview-heading").textContent = "HaliKey Pro v3.0 Layout";
      $("hw-preview-sub").textContent = "Click any control, jack, or LED to jump to its configuration below.";
    } else if (profile.id === "midi-plus") {
      $("hw-preview-heading").textContent = "HaliKey MIDI+ Layout";
      $("hw-preview-sub").textContent = "3-input TRRS jack (Tip, Ring, Sleeve) + single RGB Status LED. Click any element to jump to its settings.";
    } else {
      $("hw-preview-heading").textContent = "HaliKey MIDI Layout";
      $("hw-preview-sub").textContent = "2-input TRS jack (Tip, Ring + optional /ptttip) + single RGB Status LED. Click any element to jump to its settings.";
    }

    $("nav-pill-audio").hidden = !profile.hasAudio;
    $("sec-audio").hidden = !profile.hasAudio;
    $("nav-pill-keyer").textContent = profile.hasHardwareKeyer ? "2. Keyer & Timing" : "2. Message Timing";
    $("nav-pill-ptt").textContent = profile.hasAudio ? "4. PTT & Break-In" : "3. PTT & Break-In";
    $("nav-pill-messages").textContent = profile.hasAudio ? "5. CW Messages" : "4. CW Messages";
    $("nav-pill-device").textContent = profile.hasAudio ? "6. Device & Firmware" : "5. Device & Firmware";

    $("sec-mapping-h").innerHTML = profile.hasKnobs
      ? "Input &amp; Knob Mapping (<code>/map</code>)"
      : "3.5mm Input Mapping (<code>/map</code>)";
    $("sec-mapping-desc").textContent = profile.hasKnobs
      ? "Remap any 3.5mm contact, top message button, or front rotary knob. Unchecked items stay omitted from partial presets (\"leave alone\" on device)."
      : profile.id === "midi-plus"
        ? "Remap Tip, Ring, or Sleeve on the 3.5mm TRRS jack to paddles, straight key, PTT, or stored messages. Unchecked items stay omitted from partial presets."
        : "Remap Tip or Ring on the 3.5mm TRS jack to paddles, straight key, PTT, or stored messages. Unchecked items stay omitted from partial presets.";

    $("mapping-jacks-title").textContent = profile.id === "pro"
      ? "3.5mm TRRS Sockets"
      : profile.id === "midi-plus"
        ? "3.5mm TRRS Socket (3 Inputs)"
        : "3.5mm TRS Socket (2 Inputs)";
    $("mapping-buttons-wrap").hidden = !profile.hasButtons;
    $("mapping-knobs-wrap").hidden = !profile.hasKnobs;

    $("wiring-guide-title").textContent = profile.id === "pro"
      ? "Live 3.5mm TRRS Wiring Guide"
      : profile.id === "midi-plus"
        ? "Live TRRS & Headset Splitter Guide"
        : "Live 3.5mm TRS Wiring Guide";
    $("wiring-guide-desc").textContent = profile.id === "midi"
      ? "Updates live from your Tip/Ring mappings and /ptttip setting."
      : "Updates automatically from your mappings.";

    $("sec-keyer-h").textContent = profile.hasHardwareKeyer ? "Keyer & Timing" : "Message Speed, Timing & Input";
    $("sec-keyer-desc").textContent = profile.hasHardwareKeyer
      ? "Keyer mode, speeds, weights, debounce, and MoMIDI timing."
      : "Stored CW message speed & weights, paddle swap, debounce, and MoMIDI timing. Paddles send raw MIDI Notes 20 & 21 to your computer software keyer.";

    $("sec-ptt-desc").textContent = profile.id === "midi"
      ? "Configure /ptttip (parallel PTT switch on Tip) and automatic MIDI Note 31 PTT with stored CW messages."
      : profile.hasHardwareKeyer
        ? "Assert MIDI Note 31 automatically when keying or sending CW messages, with lead delay and hang time."
        : "Assert MIDI Note 31 automatically when sending stored CW messages, with lead delay and hang time.";

    $("sec-messages-desc").innerHTML = profile.hasAudio
      ? "Wrap prosigns in angle brackets to run characters together (e.g. <code>&lt;sk&gt;</code>, <code>&lt;ar&gt;</code>, <code>&lt;hh&gt;</code>). Preview timing and audio in your browser, play locally via <code>/playmsg</code>, or transmit over MIDI via <code>/sendmsg</code>."
      : "Wrap prosigns in angle brackets (e.g. <code>&lt;sk&gt;</code>, <code>&lt;ar&gt;</code>, <code>&lt;hh&gt;</code>). Stored messages send timed CW over MIDI Note 30 when triggered by <code>/sendmsg</code> or a mapped input.";

    $("btn-write-device").textContent = `Write to ${profile.shortName}`;
  }

  // --- Rendering ---
  function renderHeaderAndPresets() {
    const profile = activeProfile();
    $("preset-name").value = draft.name || "";
    $("preset-desc").value = draft.description || "";
    const count = countIncludedItems(draft);
    $("draft-badge").textContent = `${draftDirty ? "Unsaved" : "Ready"} · ${profile.shortName} · ${draft.name || "Untitled"} (${count} included)`;
    $("preset-scope-note").textContent = count === 0
      ? `Blank partial preset for ${profile.name} — check any settings, mappings, or messages below to include them.`
      : `${count} item${count === 1 ? "" : "s"} included for ${profile.name}. Omitted items are left unchanged when applied to a device.`;
  }

  function renderWarnings(effective) {
    const stack = $("config-warnings");
    stack.textContent = "";
    const warnings = collectConfigWarnings(effective);
    for (const w of warnings) {
      const div = document.createElement("div");
      div.className = `alert ${w.severity === "warning" ? "alert-warning" : ""}`;
      const strong = document.createElement("strong");
      strong.textContent = w.title;
      const p = document.createElement("div");
      p.textContent = w.detail;
      div.append(strong, p);
      stack.append(div);
    }
  }

  function renderEnclosure(effective) {
    const profile = activeProfile();
    const s = effective.settings;

    if (profile.id === "pro") {
      const modeLabel = KEYER_MODES.find((m) => m.id === s.mode)?.oledLabel ?? s.mode;
      const knobPos = (s.wpm - s.wpmmin) / Math.max(1, s.wpmmax - s.wpmmin);
      const msgs = {};
      for (const slot of MESSAGE_SLOTS) {
        msgs[slot] = (effective.messages[slot] || "").trim() ? "blue" : "off";
      }
      panel.update({
        oled: {
          topLeft: "HaliKey Pro",
          bottomLeft: modeLabel,
          right: String(s.wpm),
        },
        leds: {
          brightness: s.led ? s.ledbrightness / 100 : 0,
          status: "off",
          msgs,
          ohisGreen: true,
          ohisYellow: false,
        },
        knobs: {
          "usb-knob": 0.72,
          "morse-knob": 0.55,
          "speed-knob": Math.max(0, Math.min(1, knobPos)),
        },
      });
    } else {
      panel.update({
        leds: {
          brightness: s.led ? (s.ledbrightness ?? 100) / 100 : 0,
          status: s.led ? "blue" : "off",
        },
      });
    }
  }

  function renderMappingGrid(container, inputs, actionsList, effective) {
    container.textContent = "";
    for (const inp of inputs) {
      const included = Object.prototype.hasOwnProperty.call(draft.mappings, inp.id);
      const val = included ? draft.mappings[inp.id] : effective.mappings[inp.id];
      const changed = Boolean(
        deviceConfig &&
        deviceConfig.device === activeDeviceId() &&
        included &&
        draft.mappings[inp.id] !== deviceConfig.mappings[inp.id]
      );

      const card = document.createElement("div");
      card.className = `map-item${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}${focusedInputId === inp.id ? " is-focused" : ""}`;

      const head = document.createElement("div");
      head.className = "map-item-head";

      const left = document.createElement("div");
      const lbl = document.createElement("div");
      lbl.className = "map-item-label";
      lbl.textContent = inp.label;
      const meta = document.createElement("div");
      meta.className = "map-item-contact";
      meta.textContent = inp.contact ? `${inp.id} · ${inp.contact}` : inp.id;
      left.append(lbl, meta);

      const incLabel = document.createElement("label");
      incLabel.className = "inline-check small partial-include-toggle";
      incLabel.title = "Include this mapping in the preset";
      const inc = document.createElement("input");
      inc.type = "checkbox";
      inc.checked = included;
      inc.addEventListener("change", () => {
        if (inc.checked) includeMapping(inp.id, val);
        else omitMapping(inp.id);
      });
      incLabel.append(inc, document.createTextNode(included ? "Included" : "Leave alone"));
      head.append(left, incLabel);

      const sel = document.createElement("select");
      sel.className = "select";
      sel.setAttribute("aria-label", `Action for ${inp.label}`);
      for (const act of actionsList) {
        const opt = document.createElement("option");
        opt.value = act.id;
        opt.textContent = act.label;
        sel.append(opt);
      }
      sel.value = val;
      sel.addEventListener("change", () => includeMapping(inp.id, sel.value));

      card.append(head, sel);
      if (changed) {
        const note = document.createElement("div");
        note.className = "small muted";
        note.textContent = `Device: ${deviceConfig.mappings[inp.id]}`;
        card.append(note);
      }
      container.append(card);
    }
  }

  function renderCategorySettings(category, container, effective) {
    container.textContent = "";
    const profile = activeProfile();
    const defs = activeSettingDefs().filter((d) => d.category === category);
    for (const def of defs) {
      const included = Object.prototype.hasOwnProperty.call(draft.settings, def.key);
      const val = included ? draft.settings[def.key] : effective.settings[def.key];
      const changed = Boolean(
        deviceConfig &&
        deviceConfig.device === profile.id &&
        included &&
        !valuesEqual(draft.settings[def.key], deviceConfig.settings[def.key])
      );

      const card = document.createElement("div");
      card.className = `setting-card${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}`;

      const head = document.createElement("div");
      head.className = "setting-card-head";

      const titleWrap = document.createElement("div");
      const title = document.createElement("div");
      title.className = "setting-title";
      title.textContent = def.label;
      const meta = document.createElement("div");
      meta.className = "setting-meta";
      meta.textContent = profile.hasOled && def.menu ? `${def.command} · ${def.menu}` : `${def.command} · Serial CLI`;
      titleWrap.append(title, meta);

      const incLabel = document.createElement("label");
      incLabel.className = "inline-check small partial-include-toggle";
      const inc = document.createElement("input");
      inc.type = "checkbox";
      inc.checked = included;
      inc.addEventListener("change", () => {
        if (inc.checked) includeSetting(def.key, val);
        else omitSetting(def.key);
      });
      incLabel.append(inc, document.createTextNode(included ? "Included" : "Leave alone"));
      head.append(titleWrap, incLabel);

      const ctrlRow = document.createElement("div");
      ctrlRow.className = "setting-control-row";

      if (def.type === "enum") {
        const sel = document.createElement("select");
        sel.className = "select";
        sel.setAttribute("aria-label", def.label);
        const list = def.key === "mode" ? KEYER_MODES : VOLUME_MODES;
        for (const item of list) {
          const opt = document.createElement("option");
          opt.value = item.id;
          opt.textContent = item.label;
          sel.append(opt);
        }
        sel.value = val;
        sel.addEventListener("change", () => includeSetting(def.key, sel.value));
        ctrlRow.append(sel);
      } else if (def.type === "bool") {
        const toggleLabel = document.createElement("label");
        toggleLabel.className = "inline-check";
        const chk = document.createElement("input");
        chk.type = "checkbox";
        chk.checked = Boolean(val);
        chk.addEventListener("change", () => includeSetting(def.key, chk.checked));
        toggleLabel.append(chk, document.createTextNode(val ? "Enabled (On)" : "Disabled (Off)"));
        ctrlRow.append(toggleLabel);
      } else if (def.type === "int") {
        const num = document.createElement("input");
        num.type = "number";
        num.className = "input mono";
        num.min = String(def.min);
        num.max = String(def.max);
        num.step = "1";
        num.value = String(val);
        num.setAttribute("aria-label", def.label);
        num.addEventListener("change", () => {
          let n = Math.round(Number(num.value));
          if (!Number.isFinite(n)) return;
          n = Math.max(def.min, Math.min(def.max, n));
          if (def.key === "wpmmin" && effective.settings.wpmmax !== undefined && n >= effective.settings.wpmmax) {
            n = effective.settings.wpmmax - 1;
          }
          if (def.key === "wpmmax" && effective.settings.wpmmin !== undefined && n <= effective.settings.wpmmin) {
            n = effective.settings.wpmmin + 1;
          }
          includeSetting(def.key, n);
        });
        ctrlRow.append(num);
        if (def.unit) {
          const u = document.createElement("span");
          u.className = "small muted mono";
          u.textContent = `${def.unit} (${def.min}–${def.max})`;
          ctrlRow.append(u);
        }
      } else if (def.type === "nullableInt") {
        const num = document.createElement("input");
        num.type = "number";
        num.className = "input mono";
        num.min = String(def.min);
        num.max = String(effective.settings.wpm);
        num.placeholder = "Standard (off)";
        num.value = val === null || val === undefined ? "" : String(val);
        num.setAttribute("aria-label", def.label);
        num.addEventListener("change", () => {
          if (num.value.trim() === "") {
            includeSetting(def.key, null);
            return;
          }
          let n = Math.round(Number(num.value));
          if (!Number.isFinite(n)) return;
          n = Math.max(def.min, Math.min(effective.settings.wpm, n));
          includeSetting(def.key, n);
        });
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "btn btn-ghost btn-sm";
        clearBtn.textContent = "Off";
        clearBtn.addEventListener("click", () => includeSetting(def.key, null));
        ctrlRow.append(num, clearBtn);
      } else if (def.type === "debounce") {
        const modeSel = document.createElement("select");
        modeSel.className = "select";
        modeSel.innerHTML = `<option value="auto">Auto</option><option value="manual">Manual (ms)</option>`;
        modeSel.value = val === "auto" ? "auto" : "manual";
        const num = document.createElement("input");
        num.type = "number";
        num.className = "input mono";
        num.min = "0";
        num.max = "50";
        num.value = val === "auto" ? "5" : String(val);
        num.hidden = val === "auto";
        modeSel.addEventListener("change", () => {
          if (modeSel.value === "auto") includeSetting("debounce", "auto");
          else includeSetting("debounce", Math.max(0, Math.min(50, Math.round(Number(num.value) || 5))));
        });
        num.addEventListener("change", () => {
          const n = Math.max(0, Math.min(50, Math.round(Number(num.value) || 0)));
          includeSetting("debounce", n);
        });
        ctrlRow.append(modeSel, num);
      } else if (def.type === "weights") {
        const grid = document.createElement("div");
        grid.className = "weights-inputs";
        const fields = [
          { sub: "dah", label: "Dah", min: 1, max: 10 },
          { sub: "charSpace", label: "Char space", min: 1, max: 20 },
          { sub: "wordSpace", label: "Word space", min: 1, max: 30 },
        ];
        for (const f of fields) {
          const fl = document.createElement("label");
          fl.textContent = f.label;
          const inp = document.createElement("input");
          inp.type = "number";
          inp.className = "input mono";
          inp.step = "0.1";
          inp.min = String(f.min);
          inp.max = String(f.max);
          inp.value = String(val[f.sub]);
          inp.addEventListener("change", () => {
            const n = Number(inp.value);
            if (!Number.isFinite(n)) return;
            const next = { ...val, [f.sub]: Math.max(f.min, Math.min(f.max, n)) };
            includeSetting("weights", next);
          });
          fl.append(inp);
          grid.append(fl);
        }
        ctrlRow.append(grid);
      }

      const help = document.createElement("div");
      help.className = "small muted";
      help.textContent = def.help;

      card.append(head, ctrlRow, help);
      container.append(card);
    }
  }

  function renderMessages(effective) {
    const profile = activeProfile();
    const container = $("messages-editor");
    container.textContent = "";
    const isLegacy = Boolean(transport?.connected && deviceShowInfo?.legacyFirmware);

    for (const slot of MESSAGE_SLOTS) {
      const included = Object.prototype.hasOwnProperty.call(draft.messages, slot);
      const text = included ? draft.messages[slot] : (effective.messages[slot] || "");
      const changed = Boolean(
        deviceConfig &&
        deviceConfig.device === profile.id &&
        included &&
        (draft.messages[slot] || "").trim() !== (deviceConfig.messages[slot] || "").trim()
      );

      const card = document.createElement("div");
      card.className = `msg-card${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}`;

      const head = document.createElement("div");
      head.className = "row spread";
      const durMs = estimateMessageDurationMs(text, effective.settings);
      const durSec = durMs > 0 ? `${(durMs / 1000).toFixed(1)}s @ ${effective.settings.wpm} WPM` : "Empty";
      const title = document.createElement("div");
      title.innerHTML = `<strong>Message ${slot}</strong> <span class="small muted mono">(/msg ${slot} · ${durSec})</span>`;

      const incLabel = document.createElement("label");
      incLabel.className = "inline-check small partial-include-toggle";
      const inc = document.createElement("input");
      inc.type = "checkbox";
      inc.checked = included;
      inc.addEventListener("change", () => {
        if (inc.checked) includeMessage(slot, text);
        else omitMessage(slot);
      });
      incLabel.append(inc, document.createTextNode(included ? "Included" : "Leave alone"));
      head.append(title, incLabel);

      const inputRow = document.createElement("div");
      inputRow.className = "row";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "input mono";
      inp.style.flex = "1 1 280px";
      inp.maxLength = 256;
      inp.placeholder = `e.g. cq pota de n6mts n6mts k`;
      inp.value = text;
      inp.addEventListener("input", () => {
        draft.messages[slot] = inp.value;
        draftDirty = true;
        draftOrigin = "edited";
        saveCurrentDraftSlot();
        morseBox.textContent = inp.value.trim() ? encodeMorseDisplay(inp.value) : "(empty)";
        renderHeaderAndPresets();
        renderDiffBar();
      });

      const playLocalBtn = document.createElement("button");
      playLocalBtn.type = "button";
      playLocalBtn.className = "btn btn-secondary btn-sm";
      playLocalBtn.textContent = "Preview audio";
      playLocalBtn.disabled = !text.trim();
      playLocalBtn.addEventListener("click", () => {
        audioEngine.previewMessage(inp.value, {
          ...effective.settings,
          tone: effective.settings.tone ?? 600,
          ramp: effective.settings.ramp ?? 5,
        });
      });

      inputRow.append(inp, playLocalBtn);

      if (profile.hasAudio) {
        const devPlayBtn = document.createElement("button");
        devPlayBtn.type = "button";
        devPlayBtn.className = "btn btn-ghost btn-sm";
        devPlayBtn.textContent = "/playmsg";
        devPlayBtn.title = "Play this message in connected HaliKey Pro headphones (does not key MIDI)";
        devPlayBtn.disabled = !transport?.connected || busy || isLegacy;
        devPlayBtn.addEventListener("click", async () => {
          try {
            await transport.sendCommand(`/playmsg ${slot}`);
          } catch (err) {
            setConnStatus("", err.message);
          }
        });
        inputRow.append(devPlayBtn);
      }

      const devSendBtn = document.createElement("button");
      devSendBtn.type = "button";
      devSendBtn.className = "btn btn-ghost btn-sm";
      devSendBtn.textContent = "/sendmsg";
      devSendBtn.title = `Send Message ${slot} over MIDI Note 30 on connected ${profile.name}`;
      devSendBtn.disabled = !transport?.connected || busy || isLegacy;
      devSendBtn.addEventListener("click", async () => {
        try {
          await transport.sendCommand(`/sendmsg ${slot}`);
        } catch (err) {
          setConnStatus("", err.message);
        }
      });
      inputRow.append(devSendBtn);

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-ghost btn-sm";
      clearBtn.textContent = "Clear";
      clearBtn.addEventListener("click", () => includeMessage(slot, ""));
      inputRow.append(clearBtn);

      // Prosign helper chips
      const chips = document.createElement("div");
      chips.className = "prosign-chips";
      for (const ps of COMMON_PROSIGNS) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip-btn";
        chip.textContent = ps.label;
        chip.title = `Insert ${ps.token} — ${ps.meaning}`;
        chip.addEventListener("click", () => {
          const next = (inp.value ? inp.value.trimEnd() + " " : "") + ps.token;
          includeMessage(slot, next);
        });
        chips.append(chip);
      }

      const morseBox = document.createElement("div");
      morseBox.className = "msg-morse-preview";
      morseBox.textContent = text.trim() ? encodeMorseDisplay(text) : "(empty)";

      card.append(head, inputRow, chips, morseBox);
      container.append(card);
    }
  }

  function renderDiffBar() {
    const isLegacy = Boolean(transport?.connected && deviceShowInfo?.legacyFirmware);
    const connected = Boolean(transport?.connected && deviceConfig && !isLegacy);
    const stickyBar = $("sticky-save-bar");
    $("diff-bar").hidden = !connected;
    if (!connected) {
      $("diff-review-panel").hidden = true;
      if (stickyBar) stickyBar.hidden = true;
      return;
    }

    const profile = activeProfile();
    const { changes, commands } = computeDiff(
      { ...draft, device: profile.id },
      deviceConfig,
      activeReleaseSchema(),
    );
    const inConfigurator = (getCurrentView?.() || "configurator") === "configurator";
    if (changes.length === 0) {
      $("diff-summary").textContent = `Draft matches connected ${profile.name} (no pending changes).`;
      $("btn-toggle-review").disabled = true;
      $("diff-review-panel").hidden = true;
      if (stickyBar) stickyBar.hidden = true;
    } else {
      const label = `${changes.length} pending ${changes.length === 1 ? "change" : "changes"} (${commands.length} serial ${commands.length === 1 ? "command" : "commands"})`;
      $("diff-summary").textContent = label;
      $("btn-toggle-review").disabled = false;
      if (stickyBar) {
        stickyBar.hidden = !inConfigurator;
        $("sticky-save-summary").textContent = `${changes.length} unsaved ${changes.length === 1 ? "change" : "changes"} for ${profile.name}`;
        $("btn-sticky-review").textContent = transport?.kind === "virtual"
          ? `Review & Apply (Practice)`
          : `Review & Save to ${profile.shortName}`;
      }
      const list = $("diff-list");
      list.textContent = "";
      for (const ch of changes) {
        const li = document.createElement("li");
        li.innerHTML = `<strong>${ch.label}:</strong> <span class="diff-before"></span> → <span class="diff-after"></span>`;
        li.querySelector(".diff-before").textContent = ch.before;
        li.querySelector(".diff-after").textContent = ch.after;
        list.append(li);
      }
      const previewCmds = $("chk-auto-save-write").checked ? [...commands, "/save"] : commands;
      $("diff-commands-pre").textContent = previewCmds.join("\n");
    }
  }

  function renderConnectionControls() {
    const connected = Boolean(transport?.connected);
    const isDemo = Boolean(connected && transport?.kind === "virtual");
    const isLegacy = Boolean(connected && deviceShowInfo?.legacyFirmware);
    const rel = activeReleaseEntry();

    $("conn-disconnected-actions").hidden = connected;
    $("conn-connected-actions").hidden = !connected;
    $("usb-extra-row").hidden = connected;
    $("demo-mode-banner").hidden = !isDemo;
    $("btn-device-disconnect").textContent = isDemo ? "Exit Practice" : "Disconnect";
    $("btn-device-save").disabled = !connected || busy || isLegacy;
    $("btn-console-send").disabled = !connected || busy;
    $("btn-set-device-id").disabled = !connected || busy || isLegacy;
    $("btn-device-reboot").disabled = !connected || busy;
    $("btn-device-wipe").disabled = !connected || busy || isLegacy;
    for (const btn of document.querySelectorAll(".console-quick")) {
      btn.disabled = !connected || busy;
    }

    const infoStrip = $("device-info-strip");
    if (connected) {
      infoStrip.hidden = false;
      const profile = activeProfile();
      const parts = [
        isDemo ? `Practice Simulator: ${profile.name}` : `Connected: ${transport.label}`,
        `Model: ${profile.name}`,
        deviceShowInfo?.firmware ? `Firmware: ${deviceShowInfo.firmware}` : null,
        rel && rel.source !== "bundled" ? `Schema: ${rel.resolvedVersion} (${rel.source})` : null,
        deviceShowInfo?.deviceId ? `Device ID: ${deviceShowInfo.deviceId}` : null,
        deviceShowInfo?.disabledInputs?.length ? `Disabled at boot: ${deviceShowInfo.disabledInputs.join(", ")}` : null,
      ].filter(Boolean);
      infoStrip.textContent = parts.join("  ·  ");
      if (deviceShowInfo?.deviceId && !$("input-device-id").value) {
        $("input-device-id").value = deviceShowInfo.deviceId;
      }
    } else {
      infoStrip.hidden = true;
    }

    // Original pre-rewrite HaliKey MIDI firmware banner
    const legacyBanner = $("legacy-firmware-banner");
    if (isLegacy) {
      legacyBanner.hidden = false;
      legacyBanner.innerHTML = "";
      const headRow = document.createElement("div");
      headRow.className = "row spread";
      const strong = document.createElement("strong");
      strong.textContent = `Original HaliKey MIDI firmware detected (${deviceShowInfo.built || "pre-2026-12"})`;
      const actionRow = document.createElement("div");
      actionRow.className = "row";
      const flashBtn = document.createElement("button");
      flashBtn.type = "button";
      flashBtn.className = "btn btn-primary btn-sm";
      flashBtn.textContent = "Update Firmware…";
      flashBtn.addEventListener("click", () => openFirmwareFlasher());
      const extLink = document.createElement("a");
      extLink.className = "btn btn-ghost btn-sm";
      extLink.href = FLASHER_URL;
      extLink.target = "_blank";
      extLink.rel = "noopener";
      extLink.textContent = "Halibut Flasher ↗";
      actionRow.append(flashBtn, extLink);
      headRow.append(strong, actionRow);

      const p = document.createElement("div");
      p.textContent = "This unit is running the first-generation HaliKey MIDI firmware, which works great for paddles/PTT and serial console commands, but predates /dump, /map, and stored CW messages. Update to the unified firmware (2026-12-21.0) right here to unlock full configurator presets — your LED, Timing, and PTT settings are preserved.";

      const ls = deviceShowInfo.legacySettings || {};
      const flagSummary = [
        ls.led !== undefined ? `LEDs: ${ls.led ? "On" : "Off"}` : null,
        ls.timing !== undefined ? `Timing: ${ls.timing ? "On" : "Off"}` : null,
        ls.ptttip !== undefined ? `PTT on Tip: ${ls.ptttip ? "On" : "Off"}` : null,
      ].filter(Boolean).join("  ·  ");

      legacyBanner.append(headRow, p);
      if (flagSummary) {
        const flagsEl = document.createElement("div");
        flagsEl.className = "small mono";
        flagsEl.textContent = `Current unit settings: ${flagSummary}`;
        legacyBanner.append(flagsEl);
      }
    } else {
      legacyBanner.hidden = true;
    }

    // Update-available or fallback-schema banner
    const updateBanner = $("update-available-banner");
    if (connected && !isLegacy && rel && (rel.updateAvailable || rel.source === "bundled-fallback")) {
      updateBanner.hidden = false;
      updateBanner.innerHTML = "";
      const headRow = document.createElement("div");
      headRow.className = "row spread";
      const strong = document.createElement("strong");
      const p = document.createElement("div");
      if (rel.updateAvailable) {
        strong.textContent = `Firmware update available (${rel.requestedVersion} → ${rel.latestVersion})`;
        const flashBtn = document.createElement("button");
        flashBtn.type = "button";
        flashBtn.className = "btn btn-primary btn-sm";
        flashBtn.textContent = "Update Firmware…";
        flashBtn.addEventListener("click", () => openFirmwareFlasher());
        headRow.append(strong, flashBtn);
        p.innerHTML =
          `Configurator loaded the ${rel.source === "remote" ? "exact release-tree" : "compatible"} schema for <code>${rel.requestedVersion}</code>. ` +
          `Update right here or via the <a href="${FLASHER_URL}" target="_blank" rel="noopener">Halibut Firmware Updater ↗</a> (export a JSON or <code>/dump</code> backup first).`;
      } else {
        strong.textContent = `Using bundled schema for firmware ${rel.requestedVersion}`;
        headRow.append(strong);
        p.innerHTML =
          `No published <code>releases/${rel.requestedVersion}/schema.json</code> was reachable yet; falling back cleanly to the bundled <code>${rel.resolvedVersion}</code> schema.`;
      }
      updateBanner.append(headRow, p);
    } else {
      updateBanner.hidden = true;
    }

    const warnBox = $("device-parse-warnings");
    if (connected && parseWarnings.length > 0) {
      warnBox.hidden = false;
      warnBox.innerHTML = "";
      const strong = document.createElement("strong");
      strong.textContent = `Some /dump lines were not recognized (${parseWarnings.length})`;
      const p = document.createElement("div");
      p.textContent = parseWarnings.slice(0, 5).join(" · ") + (parseWarnings.length > 5 ? ` (+${parseWarnings.length - 5} more)` : "") +
        " — Click \"Copy bench transcript\" above so we can update the parser or release schema for this firmware version.";
      warnBox.append(strong, p);
    } else {
      warnBox.hidden = true;
    }

    onConnectionChange?.({
      connected,
      kind: transport?.kind ?? "offline",
      label: transport?.label ?? "Offline",
    });
  }

  function render() {
    renderDeviceChrome();
    const profile = activeProfile();
    if (!profile.hasFirmware) return;
    const effective = getEffectiveConfig();
    const { digital, knobs } = activeMappingInputs();

    renderHeaderAndPresets();
    renderWarnings(effective);
    renderEnclosure(effective);
    renderMappingGrid($("mapping-jacks-grid"), digital.filter((i) => i.group !== "buttons"), DIGITAL_ACTIONS, effective);
    if (profile.hasButtons) {
      renderMappingGrid($("mapping-buttons-grid"), digital.filter((i) => i.group === "buttons"), DIGITAL_ACTIONS, effective);
    }
    if (profile.hasKnobs) {
      renderMappingGrid($("mapping-knobs-grid"), knobs, KNOB_ACTIONS, effective);
    }
    renderTrrsDiagrams($("trrs-diagram-mount"), effective.mappings, {
      deviceModel: profile.id,
      pttTipOn: Boolean(effective.settings.ptttip),
    });
    renderCategorySettings("keyer", $("settings-keyer"), effective);
    if (profile.hasAudio) {
      renderCategorySettings("audio", $("settings-audio"), effective);
    }
    renderCategorySettings("ptt", $("settings-ptt"), effective);
    renderCategorySettings("device", $("settings-device"), effective);
    renderMessages(effective);
    renderConnectionControls();
    renderDiffBar();
  }

  // --- Connection Lifecycle ---
  async function connectTransport(nextTransport, { port = null, fromLaunchpad = false } = {}) {
    if (busy) return;
    if (transport?.connected) {
      try { await transport.disconnect(); } catch {}
    }
    busy = true;
    setConnStatus("Connecting and reading device settings…");
    renderConnectionControls();
    try {
      await nextTransport.connect({ showAllPorts: $("chk-show-all-ports").checked, port });
      transport = nextTransport;
      transport.onLog(({ dir, text }) => appendConsoleLog(dir, text));
      transport.onDisconnect((reason) => {
        transport = null;
        deviceConfig = null;
        deviceShowInfo = null;
        rawShowText = "";
        rawDumpText = "";
        parseWarnings = [];
        onDeviceChange?.({ locked: false });
        setConnStatus(reason || "Disconnected.");
        refreshAuthorizedPort();
        render();
      });

      const state = await transport.readDeviceState(releaseRegistry);
      deviceConfig = state.config;
      deviceShowInfo = state.showInfo;
      rawShowText = state.rawShow;
      rawDumpText = state.rawDump;
      parseWarnings = state.warnings;

      // Sync global device model & release schema from connected hardware and enter workspace
      onDeviceChange?.({
        deviceModel: state.deviceModel,
        releaseEntry: state.releaseEntry,
        locked: transport.kind === "webserial",
        enterWorkspace: true,
      });
      refreshBuiltinSelect(state.deviceModel);

      // Restore cached draft for the detected model if one exists (and wasn't just launched fresh from /)
      const cached = draftsByDevice[state.deviceModel];
      if (!fromLaunchpad && cached && draft.device !== state.deviceModel) {
        draft = cached.draft;
        draftDirty = cached.dirty;
        draftOrigin = cached.origin;
        setPartialMode(cached.partialMode);
      }

      const profile = getDeviceProfile(state.deviceModel);
      const warnSuffix = state.warnings.length ? ` (${state.warnings.length} unrecognized /dump lines — see notice above)` : "";
      if (state.showInfo.legacyFirmware) {
        setConnStatus(transport.kind === "virtual"
          ? `Practice Mode: ${profile.name} (Original MIDI firmware).`
          : `Connected to ${transport.label} (Original MIDI firmware).`);
        draft = createFullPresetFromConfig(deviceConfig, `Original ${profile.shortName} Firmware`, "Read from original HaliKey MIDI firmware.");
        draftDirty = false;
        draftOrigin = "device";
        setPartialMode(false);
        saveCurrentDraftSlot();
      } else {
        setConnStatus(transport.kind === "virtual"
          ? `Practice Mode active (${profile.name}) · simulated ${state.recognizedCount} command entries.`
          : `Connected to ${transport.label} (${profile.name}) · read ${state.recognizedCount} command entries.${warnSuffix}`);

        const hasUserPreset = !fromLaunchpad && (
          draftDirty ||
          draftOrigin === "saved" ||
          draftOrigin === "imported" ||
          draftOrigin === "starter"
        );
        const candidateDraft = draft.device === state.deviceModel
          ? draft
          : filterPresetForDevice(draft, state.deviceModel, state.releaseEntry?.schema || null);
        const diff = computeDiff(candidateDraft, deviceConfig, state.releaseEntry?.schema || null);

        if (hasUserPreset && diff.changes.length > 0) {
          draft = candidateDraft;
          $("connect-choice-body").textContent =
            `Read ${transport.label} (${profile.name}${deviceShowInfo?.firmware ? `, firmware ${deviceShowInfo.firmware}` : ""}). ` +
            `Your current preset ("${draft.name || "Untitled"}") differs in ${diff.changes.length} ${diff.changes.length === 1 ? "setting" : "settings"}. ` +
            `Start from the device's current settings, or keep your preset to compare and push changes?`;
          $("dialog-connect-choice").showModal();
        } else {
          draft = createFullPresetFromConfig(
            deviceConfig,
            `${profile.shortName} ${deviceShowInfo?.deviceId || ""}`.trim(),
            `Read from connected ${profile.name}.`,
          );
          draftDirty = false;
          draftOrigin = "device";
          setPartialMode(false);
          saveCurrentDraftSlot();
        }
      }
      refreshAuthorizedPort();
      render();
    } catch (err) {
      if (transport) {
        try { await transport.disconnect(); } catch {}
        transport = null;
      }
      setConnStatus("", err?.message || "Connection failed.");
      render();
    } finally {
      busy = false;
      renderConnectionControls();
    }
  }

  // --- Event Listeners ---
  $("btn-connect-usb").addEventListener("click", () => connectTransport(new WebSerialTransport()));
  $("btn-reconnect-usb").addEventListener("click", () => {
    if (authorizedPort) connectTransport(new WebSerialTransport(), { port: authorizedPort });
    else connectTransport(new WebSerialTransport());
  });
  $("btn-practice-connect-real").addEventListener("click", () => connectTransport(new WebSerialTransport()));

  $("btn-sticky-revert").addEventListener("click", () => $("btn-revert-device").click());
  $("btn-sticky-review").addEventListener("click", () => {
    $("diff-review-panel").hidden = false;
    $("diff-bar").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  $("chk-partial-preset-mode").addEventListener("change", (e) => {
    setPartialMode(e.target.checked);
    saveCurrentDraftSlot();
  });

  $("btn-choice-start").addEventListener("click", () => {
    $("dialog-connect-choice").close();
    if (deviceConfig) {
      const profile = activeProfile();
      draft = createFullPresetFromConfig(
        deviceConfig,
        `${profile.shortName} ${deviceShowInfo?.deviceId || ""}`.trim(),
        `Read from connected ${profile.name}.`,
      );
      draftDirty = false;
      setPresetStatus(`Loaded current settings from connected ${profile.name}.`);
      render();
    }
  });
  $("btn-choice-compare").addEventListener("click", () => {
    $("dialog-connect-choice").close();
    render();
  });
  $("btn-choice-cancel").addEventListener("click", async () => {
    $("dialog-connect-choice").close();
    if (transport) await transport.disconnect();
  });

  $("btn-device-disconnect").addEventListener("click", async () => {
    if (transport) await transport.disconnect();
  });

  $("btn-device-read").addEventListener("click", async () => {
    if (!transport?.connected || busy) return;
    busy = true;
    setConnStatus(`Reading settings from ${activeProfile().name}…`);
    try {
      const state = await transport.readDeviceState(releaseRegistry);
      deviceConfig = state.config;
      deviceShowInfo = state.showInfo;
      rawShowText = state.rawShow;
      rawDumpText = state.rawDump;
      parseWarnings = state.warnings;
      onDeviceChange?.({
        deviceModel: state.deviceModel,
        releaseEntry: state.releaseEntry,
        locked: transport.kind === "webserial",
      });
      setConnStatus(`Refreshed from ${transport.label}.`);
      render();
    } catch (err) {
      setConnStatus("", err.message);
    } finally {
      busy = false;
      renderConnectionControls();
    }
  });

  $("btn-device-save").addEventListener("click", async () => {
    if (!transport?.connected || busy) return;
    try {
      const resp = await transport.sendCommand("/save");
      setConnStatus(resp || "Sent /save.");
    } catch (err) {
      setConnStatus("", err.message);
    }
  });

  $("btn-copy-show").addEventListener("click", async () => {
    if (!rawShowText) return;
    try {
      await navigator.clipboard.writeText(rawShowText);
      setConnStatus("Copied full /show output to clipboard (ready to paste for Halibut Electronics support).");
    } catch {
      setConnStatus("", "Clipboard copy failed — open Serial Console to copy /show output.");
    }
  });

  $("btn-copy-transcript").addEventListener("click", async () => {
    if (!transport?.connected) return;
    const rel = activeReleaseEntry();
    const sections = [
      `# ${activeProfile().name} Bench Transcript (${transport.label})`,
      rel ? `- Schema resolved: ${rel.resolvedVersion} (${rel.source})` : "",
      "",
      "## /show",
      "```text",
      rawShowText || "(empty)",
      "```",
      "",
      "## /dump",
      "```text",
      rawDumpText || "(empty)",
      "```",
    ].filter((s) => s !== "");
    if (parseWarnings.length > 0) {
      sections.push("", "## Parser Warnings", ...parseWarnings.map((w) => `- ${w}`));
    }
    const consoleText = $("console-log").textContent.trim();
    if (consoleText) {
      sections.push("", "## Serial Console Log", "```text", consoleText, "```");
    }
    try {
      await navigator.clipboard.writeText(sections.join("\n"));
      setConnStatus("Copied bench transcript (/show, /dump, and serial log) to clipboard.");
    } catch {
      setConnStatus("", "Clipboard copy failed — open Serial Console to copy manually.");
    }
  });

  $("btn-revert-device").addEventListener("click", () => {
    if (!deviceConfig) return;
    const profile = activeProfile();
    draft = createFullPresetFromConfig(
      deviceConfig,
      `${profile.shortName} ${deviceShowInfo?.deviceId || ""}`.trim(),
      `Reverted to connected ${profile.name}.`,
    );
    draftDirty = false;
    setPresetStatus(`Reverted draft to match connected ${profile.name}.`);
    render();
  });

  $("btn-toggle-review").addEventListener("click", () => {
    const panelEl = $("diff-review-panel");
    panelEl.hidden = !panelEl.hidden;
  });

  $("chk-auto-save-write").addEventListener("change", () => renderDiffBar());

  $("btn-write-device").addEventListener("click", async () => {
    if (!transport?.connected || !deviceConfig || busy) return;
    const { commands } = computeDiff({ ...draft, device: activeDeviceId() }, deviceConfig, activeReleaseSchema());
    if (commands.length === 0) return;
    busy = true;
    $("btn-write-device").disabled = true;
    try {
      const save = $("chk-auto-save-write").checked;
      const { readback } = await transport.applyCommands(commands, {
        save,
        releaseRegistry,
        onProgress: ({ index, total, command }) => {
          setConnStatus(`Writing (${index + 1}/${total}): ${command}`);
        },
      });
      deviceConfig = readback.config;
      deviceShowInfo = readback.showInfo;
      rawShowText = readback.rawShow;
      rawDumpText = readback.rawDump;
      parseWarnings = readback.warnings;
      $("diff-review-panel").hidden = true;
      setConnStatus(`Applied ${commands.length} command${commands.length === 1 ? "" : "s"}${save ? " and saved to flash" : ""}. Verified via /dump read-back.`);
      render();
    } catch (err) {
      setConnStatus("", `Write stopped: ${err.message}`);
      if (transport?.connected) {
        try {
          const state = await transport.readDeviceState(releaseRegistry);
          deviceConfig = state.config;
          deviceShowInfo = state.showInfo;
          rawShowText = state.rawShow;
          rawDumpText = state.rawDump;
          parseWarnings = state.warnings;
          render();
        } catch {}
      }
    } finally {
      busy = false;
      $("btn-write-device").disabled = false;
      renderConnectionControls();
    }
  });

  // Serial console
  async function sendConsoleInput() {
    const inp = $("console-input");
    const cmd = inp.value.trim();
    if (!cmd || !transport?.connected || busy) return;
    inp.value = "";
    try {
      await transport.sendCommand(cmd);
    } catch (err) {
      appendConsoleLog("sys", `Error: ${err.message}`);
    }
  }
  $("btn-console-send").addEventListener("click", sendConsoleInput);
  $("console-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); sendConsoleInput(); }
  });
  $("btn-console-clear").addEventListener("click", () => { $("console-log").textContent = ""; });
  for (const btn of document.querySelectorAll(".console-quick")) {
    btn.addEventListener("click", async () => {
      if (!transport?.connected || busy) return;
      await transport.sendCommand(btn.dataset.cmd);
    });
  }

  // Preset workspace controls
  $("preset-name").addEventListener("input", (e) => {
    draft.name = e.target.value;
    draftDirty = true;
    renderHeaderAndPresets();
  });
  $("preset-desc").addEventListener("input", (e) => {
    draft.description = e.target.value;
    draftDirty = true;
  });

  function buildValidatedDraft() {
    const candidate = {
      ...draft,
      device: activeDeviceId(),
      ...(activeReleaseEntry()?.resolvedVersion ? { firmwareVersion: activeReleaseEntry().resolvedVersion } : {}),
    };
    return validatePreset(candidate, getBaseConfig(), activeReleaseSchema());
  }

  $("btn-preset-save").addEventListener("click", () => {
    const check = buildValidatedDraft();
    if (!check.ok) {
      setPresetStatus("", check.errors.join(" "));
      return;
    }
    if (countIncludedItems(check.preset) === 0) {
      setPresetStatus("", "Include at least one setting, mapping, or message before saving.");
      return;
    }
    const key = makeStorageKey(check.preset.device, check.preset.name);
    localStorage.setItem(key, JSON.stringify(check.preset, null, 2));
    draft = check.preset;
    draftDirty = false;
    draftOrigin = "saved";
    saveCurrentDraftSlot();
    refreshSavedSelect(key);
    setPresetStatus(`Saved "${draft.name}" (${activeProfile().shortName}) in this browser.`);
    render();
  });

  $("btn-preset-export-json").addEventListener("click", () => {
    const check = buildValidatedDraft();
    if (!check.ok) { setPresetStatus("", check.errors.join(" ")); return; }
    const suffix = check.preset.device === "pro" ? "halikey-pro" : `halikey-${check.preset.device}`;
    downloadText(`${slugify(check.preset.name)}.${suffix}.json`, JSON.stringify(check.preset, null, 2) + "\n", "application/json");
    setPresetStatus(`Exported ${slugify(check.preset.name)}.${suffix}.json.`);
  });

  $("btn-preset-copy-json").addEventListener("click", async () => {
    const check = buildValidatedDraft();
    if (!check.ok) { setPresetStatus("", check.errors.join(" ")); return; }
    try {
      await navigator.clipboard.writeText(JSON.stringify(check.preset, null, 2));
      setPresetStatus("Copied preset JSON to clipboard.");
    } catch {
      setPresetStatus("", "Could not write to clipboard.");
    }
  });

  async function importJsonText(rawText) {
    const parsed = JSON.parse(rawText);
    const targetDevice = parsed.device || (activeDeviceId() === "serial" ? "pro" : activeDeviceId());
    const check = validatePreset(parsed, createFactoryConfig(targetDevice), activeReleaseSchema());
    if (!check.ok) {
      setPresetStatus("", check.errors.join(" "));
      return false;
    }
    saveCurrentDraftSlot();
    if (check.preset.device !== activeDeviceId() && transport?.kind !== "webserial") {
      onDeviceChange?.({ deviceModel: check.preset.device, enterWorkspace: true });
      refreshBuiltinSelect(check.preset.device);
    } else {
      onDeviceChange?.({ enterWorkspace: true });
    }
    const effDev = activeDeviceId() === "serial" ? check.preset.device : activeDeviceId();
    draft = check.preset.device === effDev
      ? check.preset
      : filterPresetForDevice(check.preset, effDev, activeReleaseSchema());
    draftDirty = false;
    draftOrigin = "imported";
    setPartialMode(inferPartialMode(draft, effDev));
    saveCurrentDraftSlot();
    setPresetStatus(`Imported JSON preset "${draft.name}" (${countIncludedItems(draft)} items).`);
    render();
    return true;
  }

  function applyDumpImport(rawText, explicitModel = "auto") {
    const forced = explicitModel && explicitModel !== "auto" ? explicitModel : null;
    const res = parseDumpText(rawText, { name: "Imported /dump", deviceId: forced });
    if (res.recognizedCount === 0) {
      return { ok: false, error: "No recognized HaliKey /commands found." };
    }
    saveCurrentDraftSlot();
    let targetDevice = forced;
    if (!targetDevice) {
      if (res.inferredConfidence === "explicit" && res.inferredDevice) {
        targetDevice = res.inferredDevice;
      } else {
        targetDevice = activeDeviceId() === "serial" ? "pro" : activeDeviceId();
      }
    }
    if (targetDevice !== activeDeviceId() && transport?.kind !== "webserial") {
      onDeviceChange?.({ deviceModel: targetDevice, enterWorkspace: true });
      refreshBuiltinSelect(targetDevice);
    } else {
      onDeviceChange?.({ enterWorkspace: true });
    }
    const effDev = activeDeviceId() === "serial" ? targetDevice : activeDeviceId();
    draft = filterPresetForDevice(res.preset, effDev, activeReleaseSchema());
    draftDirty = false;
    draftOrigin = "imported";
    setPartialMode(inferPartialMode(draft, effDev));
    saveCurrentDraftSlot();
    const warnMsg = res.warnings.length ? ` (${res.warnings.length} line warnings ignored)` : "";
    const ambigNote = (!forced && res.inferredConfidence === "ambiguous")
      ? ` — applied to ${getDeviceProfile(effDev).name}`
      : "";
    setPresetStatus(`Imported ${res.recognizedCount} commands from /dump${ambigNote}${warnMsg}.`);
    render();
    return { ok: true };
  }

  async function importDroppedFile(file) {
    if (!file) return;
    if (file.size > PRESET_MAX_BYTES) {
      setPresetStatus("", "File exceeds 64 KiB limit.");
      return;
    }
    const text = await file.text();
    const trimmed = text.trim();
    if (file.name.toLowerCase().endsWith(".json") || trimmed.startsWith("{")) {
      try {
        await importJsonText(text);
        return;
      } catch (err) {
        setPresetStatus("", `Invalid JSON: ${err.message}`);
        return;
      }
    }
    const res = applyDumpImport(text, "auto");
    if (!res.ok) {
      setConnStatus("", res.error);
      setPresetStatus("", res.error);
    }
  }

  $("btn-preset-import-json").addEventListener("click", () => $("file-preset-json").click());
  $("file-preset-json").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > PRESET_MAX_BYTES) {
      setPresetStatus("", "Preset file exceeds 64 KiB limit.");
      return;
    }
    try {
      await importJsonText(await file.text());
    } catch (err) {
      setPresetStatus("", `Invalid JSON: ${err.message}`);
    }
  });

  // Export / Import /dump modals
  function updateExportDumpPreview() {
    const includeSave = $("chk-export-dump-save").checked;
    const script = serializeDumpScript(draft, {
      includeSave,
      includeHeader: true,
      deviceId: activeDeviceId(),
      releaseSchema: activeReleaseSchema(),
    });
    $("pre-export-dump").textContent = script || "# (No items included in draft yet)";
  }
  $("btn-preset-export-dump").addEventListener("click", () => {
    updateExportDumpPreview();
    $("dialog-export-dump").showModal();
  });
  $("chk-export-dump-save").addEventListener("change", updateExportDumpPreview);
  $("btn-export-dump-close").addEventListener("click", () => $("dialog-export-dump").close());
  $("btn-export-dump-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("pre-export-dump").textContent);
      setPresetStatus("Copied /dump commands to clipboard.");
      $("dialog-export-dump").close();
    } catch {
      setPresetStatus("", "Clipboard copy failed.");
    }
  });
  $("btn-export-dump-download").addEventListener("click", () => {
    downloadText(`${slugify(draft.name)}.dump.txt`, $("pre-export-dump").textContent + "\n");
    $("dialog-export-dump").close();
  });

  function openImportDumpModal() {
    $("import-dump-error").textContent = "";
    $("textarea-import-dump").value = "";
    $("select-import-dump-device").value = "auto";
    $("dialog-import-dump").showModal();
  }

  $("btn-preset-import-dump").addEventListener("click", openImportDumpModal);
  $("btn-import-dump-cancel").addEventListener("click", () => $("dialog-import-dump").close());
  $("btn-import-dump-apply").addEventListener("click", () => {
    const raw = $("textarea-import-dump").value;
    const explicit = $("select-import-dump-device").value;
    const res = applyDumpImport(raw, explicit);
    if (!res.ok) {
      $("import-dump-error").textContent = res.error;
      return;
    }
    $("dialog-import-dump").close();
  });

  // Load built-in / saved / blank presets
  $("btn-load-builtin").addEventListener("click", () => {
    const found = getBuiltinPresetsForDevice(activeDeviceId()).find((p) => p.id === $("select-builtin").value);
    if (!found) return;
    draft = clonePreset(found);
    delete draft.id;
    draftDirty = false;
    draftOrigin = found.id.endsWith("factory-defaults") ? "factory" : "starter";
    setPartialMode(inferPartialMode(draft, activeDeviceId()));
    saveCurrentDraftSlot();
    setPresetStatus(`Loaded starter preset "${draft.name}".`);
    render();
  });

  $("btn-open-saved").addEventListener("click", () => {
    openSavedPresetByKey($("select-saved").value);
  });

  $("btn-delete-saved").addEventListener("click", () => {
    const storageKey = $("select-saved").value;
    if (!storageKey) return;
    const label = $("select-saved").selectedOptions?.[0]?.textContent || storageKey;
    if (!window.confirm(`Delete saved preset "${label}" from this browser?`)) return;
    localStorage.removeItem(storageKey);
    refreshSavedSelect();
    setPresetStatus(`Deleted "${label}" from browser storage.`);
  });

  $("btn-preset-empty").addEventListener("click", () => {
    draft = createEmptyPreset("Partial Preset", "Only selected settings will be changed.", activeDeviceId());
    draftDirty = true;
    draftOrigin = "edited";
    setPartialMode(true);
    saveCurrentDraftSlot();
    setPresetStatus(`Started blank partial preset for ${activeProfile().name} (all items set to Leave alone).`);
    render();
  });

  // Section bulk buttons
  $("btn-map-include-all").addEventListener("click", () => {
    const eff = getEffectiveConfig();
    for (const inp of activeMappingInputs().all) draft.mappings[inp.id] = eff.mappings[inp.id];
    markDraftModified(`Included all ${activeProfile().shortName} mappings.`);
  });
  $("btn-map-reset-defaults").addEventListener("click", () => {
    const defs = createDefaultMappings(activeDeviceId(), activeReleaseSchema());
    for (const inp of activeMappingInputs().all) draft.mappings[inp.id] = defs[inp.id];
    markDraftModified("Reset all mappings to factory defaults.");
  });

  for (const btn of document.querySelectorAll("[data-include-cat]")) {
    btn.addEventListener("click", () => {
      const cat = btn.dataset.includeCat;
      const eff = getEffectiveConfig();
      for (const def of activeSettingDefs().filter((d) => d.category === cat)) {
        draft.settings[def.key] = def.type === "weights" ? { ...eff.settings[def.key] } : eff.settings[def.key];
      }
      markDraftModified(`Included all ${cat} settings in draft.`);
    });
  }

  $("btn-msg-include-all").addEventListener("click", () => {
    const eff = getEffectiveConfig();
    for (const slot of MESSAGE_SLOTS) draft.messages[slot] = eff.messages[slot];
    markDraftModified("Included all 4 message slots.");
  });

  $("btn-tone-beep").addEventListener("click", () => {
    const eff = getEffectiveConfig();
    audioEngine.beep(eff.settings.tone ?? 600, eff.settings.ramp ?? 5, 240);
  });

  // Device ID, reboot, wipe
  $("btn-set-device-id").addEventListener("click", async () => {
    if (!transport?.connected || busy) return;
    const id = $("input-device-id").value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(id)) {
      setConnStatus("", "Device ID must be exactly 4 letters/digits (e.g. 7K3Q).");
      return;
    }
    const resp = await transport.sendCommand(`/id ${id}`);
    setConnStatus(resp || `Set Device ID to ${id} (takes effect after reboot).`);
  });

  $("btn-device-reboot").addEventListener("click", async () => {
    if (!transport?.connected || busy) return;
    const profile = activeProfile();
    if (transport.kind === "webserial") {
      transport.expectDisconnect(`${profile.name} is rebooting — click Connect over USB once it finishes starting up.`);
    }
    try {
      const resp = await transport.sendCommand("/reboot");
      if (transport?.connected) setConnStatus(resp || "Sent /reboot.");
    } catch {
      // Expected if USB CDC disconnects immediately during reboot
    }
  });

  $("btn-device-wipe").addEventListener("click", async () => {
    if (!transport?.connected || busy) return;
    const profile = activeProfile();
    if (!window.confirm(`Factory reset (/wipe) erases all settings and messages on the connected ${profile.name}. Continue?`)) return;
    if (transport.kind === "webserial") {
      transport.expectDisconnect(`Factory reset sent (/wipe). ${profile.name} is rebooting — reconnect over USB once it finishes starting up.`);
    }
    try {
      await transport.sendCommand("/wipe");
      if (transport?.connected) {
        const state = await transport.readDeviceState(releaseRegistry);
        deviceConfig = state.config;
        deviceShowInfo = state.showInfo;
        rawShowText = state.rawShow;
        rawDumpText = state.rawDump;
        parseWarnings = state.warnings;
        setConnStatus("Factory defaults restored via /wipe.");
        render();
      }
    } catch {
      // Expected if USB CDC disconnects immediately during /wipe reboot
    }
  });

  // --- Built-in UF2 Firmware Updater Modal ---
  let flasherDrive = null;
  let flasherUf2 = null;

  function logFlasher(line) {
    const el = $("flasher-log");
    const ts = new Date().toLocaleTimeString();
    el.textContent += `[${ts}] ${line}\n`;
    el.scrollTop = el.scrollHeight;
  }

  function updateFlasherButtons() {
    $("btn-flasher-write").disabled = !(flasherDrive && flasherUf2);
  }

  async function loadLatestUf2() {
    $("flasher-error").textContent = "";
    $("flasher-uf2-badge").textContent = "Fetching…";
    try {
      const uf2Url = activeReleaseEntry()?.schema?.artifacts?.uf2 || DEFAULT_UF2_URL;
      const expectedSha256 = uf2Url === DEFAULT_UF2_URL
        ? (releaseRegistry?.getCurrentManifest?.()?.sha256 || null)
        : null;
      flasherUf2 = await fetchUf2Binary(uf2Url, { onLog: logFlasher, expectedSha256 });
      const sizeKb = (flasherUf2.arrayBuffer.byteLength / 1024).toFixed(0);
      $("flasher-uf2-badge").textContent = flasherUf2.sha256Verified
        ? `${flasherUf2.name} (${sizeKb} KiB · SHA-256 ✓)`
        : `${flasherUf2.name} (${sizeKb} KiB)`;
      $("flasher-uf2-badge").className = "badge badge-accent";
    } catch (err) {
      flasherUf2 = null;
      $("flasher-uf2-badge").textContent = "Fetch failed";
      $("flasher-uf2-badge").className = "badge";
      $("flasher-error").textContent = err?.message || "Could not download latest UF2. You can still load a local .uf2 file.";
    }
    updateFlasherButtons();
  }

  function openFirmwareFlasher() {
    flasherDrive = null;
    $("flasher-log").textContent = "";
    $("flasher-error").textContent = "";
    $("flasher-step-1").classList.remove("is-done");
    $("flasher-step-2").classList.remove("is-done");
    $("flasher-step-3").classList.remove("is-done");
    $("flasher-bootsel-badge").textContent = transport?.kind === "webserial" ? `Connected (${transport.label})` : "Pick port";
    $("flasher-drive-badge").textContent = "Not picked";
    $("flasher-drive-badge").className = "badge";
    const latest = releaseRegistry?.getLatestVersion?.() || "2026-12-21.0";
    $("flasher-subtitle").innerHTML = `Latest unified firmware: <code>${latest}</code> — one <code>.uf2</code> works on HaliKey MIDI, MIDI+, and Pro (Chrome/Edge desktop).`;

    if (!isFlasherSupported()) {
      $("flasher-error").textContent = "Built-in USB drive writing requires Chrome or Edge on desktop. You can still download the .uf2 and drag-and-drop it onto the RPI-RP2 / RP2350 drive manually.";
    }

    $("dialog-firmware-flasher").showModal();
    if (!flasherUf2) {
      loadLatestUf2();
    } else {
      updateFlasherButtons();
    }
  }

  $("btn-intro-flasher").addEventListener("click", openFirmwareFlasher);
  $("btn-open-flasher").addEventListener("click", openFirmwareFlasher);
  $("btn-flasher-close").addEventListener("click", () => $("dialog-firmware-flasher").close());
  $("btn-flasher-refetch").addEventListener("click", loadLatestUf2);

  $("btn-flasher-bootsel").addEventListener("click", async () => {
    $("flasher-error").textContent = "";
    $("flasher-bootsel-badge").textContent = "Rebooting…";
    try {
      if (transport?.kind === "webserial" && transport.connected) {
        const useCmd = !deviceShowInfo?.legacyFirmware && supportsBootselCommand(deviceShowInfo?.firmware);
        await transport.enterBootsel({ useCommand: useCmd, onLog: logFlasher });
      } else {
        await pickAndEnterBootselStandalone({
          onLog: logFlasher,
          showAllPorts: $("chk-show-all-ports").checked,
        });
      }
      $("flasher-bootsel-badge").textContent = "Sent — check for drive";
      $("flasher-bootsel-badge").className = "badge badge-accent";
      $("flasher-step-1").classList.add("is-done");
    } catch (err) {
      $("flasher-bootsel-badge").textContent = "Retry";
      $("flasher-error").textContent = err?.message || "Could not trigger bootloader mode.";
    }
  });

  $("btn-flasher-pick-drive").addEventListener("click", async () => {
    $("flasher-error").textContent = "";
    try {
      const picked = await pickBootloaderDrive({ onLog: logFlasher });
      flasherDrive = picked;
      const label = picked.chip === "rp2350"
        ? "RP2350 (HaliKey Pro)"
        : picked.chip === "rp2040"
          ? "RPI-RP2 (HaliKey MIDI)"
          : picked.verified ? "Bootloader drive" : "Unverified folder";
      $("flasher-drive-badge").textContent = picked.verified ? `${label} ✓` : `${label} (no INFO_UF2.TXT)`;
      $("flasher-drive-badge").className = picked.verified ? "badge badge-accent" : "badge";
      $("flasher-step-2").classList.toggle("is-done", picked.verified);
      if (!picked.verified) {
        $("flasher-error").textContent = "Selected folder does not contain INFO_UF2.TXT. Pick the root of the RPI-RP2 or RP2350 USB drive.";
      }
      updateFlasherButtons();
    } catch (err) {
      if (err?.name !== "AbortError") {
        $("flasher-error").textContent = err?.message || "Drive selection failed.";
      }
    }
  });

  $("btn-flasher-local-uf2").addEventListener("click", () => $("file-flasher-uf2").click());
  $("file-flasher-uf2").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    $("flasher-error").textContent = "";
    try {
      const buf = await file.arrayBuffer();
      const check = validateUf2ForChip(buf, flasherDrive?.chip || null);
      if (!check.ok) throw new Error(check.error);
      flasherUf2 = { arrayBuffer: buf, name: file.name, families: check.families };
      $("flasher-uf2-badge").textContent = `${file.name} (${(buf.byteLength / 1024).toFixed(0)} KiB)`;
      $("flasher-uf2-badge").className = "badge badge-accent";
      logFlasher(`Loaded local UF2: ${file.name} (${(buf.byteLength / 1024).toFixed(1)} KiB).`);
    } catch (err) {
      $("flasher-error").textContent = err?.message || "Invalid UF2 file.";
    }
    updateFlasherButtons();
  });

  $("btn-flasher-write").addEventListener("click", async () => {
    if (!flasherDrive || !flasherUf2) return;
    $("flasher-error").textContent = "";
    $("btn-flasher-write").disabled = true;
    try {
      await writeUf2ToDrive({
        dirHandle: flasherDrive.dirHandle,
        chip: flasherDrive.chip,
        arrayBuffer: flasherUf2.arrayBuffer,
        filename: flasherUf2.name,
        onLog: logFlasher,
      });
      $("flasher-step-3").classList.add("is-done");
      setConnStatus("Firmware update written! Click Connect over USB… once your HaliKey finishes rebooting.");
    } catch (err) {
      $("flasher-error").textContent = err?.message || "Write failed.";
    } finally {
      updateFlasherButtons();
    }
  });

  // Try draft directly in Simulator
  $("btn-try-in-sim").addEventListener("click", () => {
    const devId = activeDeviceId();
    if (virtualDevice.deviceModel !== devId) {
      virtualDevice.setDeviceModel(devId, performance.now());
    }
    const eff = getEffectiveConfig();
    const script = serializeDumpScript(eff, {
      includeSave: true,
      deviceId: devId,
      releaseSchema: activeReleaseSchema(),
    });
    for (const line of script.split("\n")) {
      if (line.trim()) virtualDevice.execCommand(line.trim(), performance.now());
    }
    onSwitchView("simulator");
  });

  async function setDeviceContext(deviceModel, releaseEntry) {
    saveCurrentDraftSlot();
    if (deviceModel === "serial") {
      render();
      return;
    }
    refreshBuiltinSelect(deviceModel);
    if (draft.device !== deviceModel) {
      if (!draftsByDevice[deviceModel]) {
        draftsByDevice[deviceModel] = makeInitialDraftFor(deviceModel);
      }
      const slot = draftsByDevice[deviceModel];
      draft = slot.draft;
      draftDirty = slot.dirty;
      draftOrigin = slot.origin;
      setPartialMode(slot.partialMode);
    }
    if (transport?.kind === "virtual" && transport.connected) {
      try {
        const state = await transport.readDeviceState(releaseRegistry);
        deviceConfig = state.config;
        deviceShowInfo = state.showInfo;
        rawShowText = state.rawShow;
        rawDumpText = state.rawDump;
        parseWarnings = state.warnings;
      } catch {}
    }
    render();
  }

  setPartialMode(false);
  refreshBuiltinSelect(initialDraftDevice);
  refreshSavedSelect();
  render();

  return {
    connectUsb: (opts = {}) => connectTransport(new WebSerialTransport(), opts),
    reconnectAuthorizedPort: (opts = {}) => connectTransport(new WebSerialTransport(), { ...opts, port: authorizedPort }),
    connectVirtual: () => connectTransport(new VirtualTransport(virtualDevice)),
    openImportJson: () => $("file-preset-json").click(),
    openImportDump: openImportDumpModal,
    openFlasher: openFirmwareFlasher,
    importDroppedFile,
    setDeviceContext,
    refreshStickyBar: renderDiffBar,
    refresh: render,
  };
}
