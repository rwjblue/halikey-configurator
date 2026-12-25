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
} from "../model.ts";
import {
  computeDiff,
  parseDumpText,
  serializeDumpScript,
} from "../cli_protocol.ts";
import { getBuiltinPresetsForDevice } from "../presets_builtin.ts";
import { createHardwarePanel } from "../panel_svg.ts";
import { renderTrrsDiagrams } from "../trrs_diagram.ts";
import {
  VirtualTransport,
  WebSerialTransport,
  getAuthorizedHaliKeyPorts,
  isWebSerialSupported,
} from "../transport.ts";
import { initFlasherModal } from "./flasher_modal.ts";
import { renderMappingGrid as renderMappingGridView } from "./mapping_grid.ts";
import { renderMessagesEditor } from "./messages_editor.ts";
import { renderCategorySettings as renderCategorySettingsView } from "./settings_form.ts";
import {
  deleteSavedPresetFromStorage,
  listSavedPresetsFromStorage,
  loadPresetFromStorage,
  savePresetToStorage,
} from "./storage.ts";

const FLASHER_URL = "https://halibut-electronics.github.io/HaliKey-Releases/flasher/";

const $ = (id: string) => document.getElementById(id) as any;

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
            const det = document.querySelector<HTMLDetailsElement>(".knob-map-details");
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

  function listSavedPresets() {
    return listSavedPresetsFromStorage();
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
    const check: any = loadPresetFromStorage(storageKey, activeReleaseSchema());
    if (!check.ok) {
      setPresetStatus("", check.errors ? check.errors.join(" ") : check.error || "Could not load saved preset.");
      return;
    }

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
    $("config-page-intro-tail").innerHTML = "save presets locally, share native <code>/dump</code> scripts, or connect over USB Serial (Chrome/Edge) or to the built-in";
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
    renderMappingGridView(container, inputs, actionsList, effective, {
      draft,
      deviceConfig,
      activeDeviceId: activeDeviceId(),
      focusedInputId,
      onInclude: includeMapping,
      onOmit: omitMapping,
    });
  }

  function renderCategorySettings(category, container, effective) {
    renderCategorySettingsView(category, container, effective, {
      profile: activeProfile(),
      settingDefs: activeSettingDefs(),
      draft,
      deviceConfig,
      onInclude: includeSetting,
      onOmit: omitSetting,
    });
  }

  function renderMessages(effective) {
    renderMessagesEditor($("messages-editor"), effective, {
      profile: activeProfile(),
      draft,
      deviceConfig,
      isLegacy: Boolean(transport?.connected && deviceShowInfo?.legacyFirmware),
      connected: Boolean(transport?.connected),
      busy,
      audioEngine,
      onInputEdit: (slot, value) => {
        draft.messages[slot] = value;
        draftDirty = true;
        draftOrigin = "edited";
        saveCurrentDraftSlot();
        renderHeaderAndPresets();
        renderDiffBar();
      },
      onInclude: includeMessage,
      onOmit: omitMessage,
      onSendCommand: async (cmd) => {
        try {
          await transport.sendCommand(cmd);
        } catch (err: any) {
          setConnStatus("", err.message);
        }
      },
    });
  }

  function renderDiffBar() {
    const isLegacy = Boolean(transport?.connected && deviceShowInfo?.legacyFirmware);
    const connected = Boolean(transport?.connected && deviceConfig && !isLegacy);
    const stickyBar = $("sticky-save-bar");
    $("diff-bar").hidden = !connected;
    if (!connected) {
      $("diff-review-panel").hidden = true;
      if (stickyBar) stickyBar.hidden = true;
      document.body.classList.remove("has-sticky-save-bar");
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
      document.body.classList.remove("has-sticky-save-bar");
    } else {
      const label = `${changes.length} pending ${changes.length === 1 ? "change" : "changes"} (${commands.length} serial ${commands.length === 1 ? "command" : "commands"})`;
      $("diff-summary").textContent = label;
      $("btn-toggle-review").disabled = false;
      const showSticky = Boolean(stickyBar && inConfigurator);
      if (stickyBar) {
        stickyBar.hidden = !inConfigurator;
        $("sticky-save-summary").textContent = `${changes.length} unsaved ${changes.length === 1 ? "change" : "changes"} for ${profile.name}`;
        $("btn-sticky-review").textContent = transport?.kind === "virtual"
          ? `Review & Apply (Practice)`
          : `Review & Save to ${profile.shortName}`;
      }
      document.body.classList.toggle("has-sticky-save-bar", showSticky);
      const list = $("diff-list");
      list.textContent = "";
      for (const ch of changes) {
        const li = document.createElement("li");
        const strong = document.createElement("strong");
        strong.textContent = `${ch.label}:`;
        const beforeSpan = document.createElement("span");
        beforeSpan.className = "diff-before";
        beforeSpan.textContent = ch.before;
        const afterSpan = document.createElement("span");
        afterSpan.className = "diff-after";
        afterSpan.textContent = ch.after;
        li.append(strong, document.createTextNode(" "), beforeSpan, document.createTextNode(" → "), afterSpan);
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
    for (const btn of document.querySelectorAll<HTMLButtonElement>(".console-quick")) {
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
      if (deviceShowInfo?.deviceId && $("input-device-id").dataset.forDevice !== deviceShowInfo.deviceId) {
        $("input-device-id").value = deviceShowInfo.deviceId;
        $("input-device-id").dataset.forDevice = deviceShowInfo.deviceId;
      }
    } else {
      infoStrip.hidden = true;
      $("input-device-id").value = "";
      delete $("input-device-id").dataset.forDevice;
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

        const reqCode = document.createElement("code");
        reqCode.textContent = String(rel.requestedVersion);
        const flasherLink = document.createElement("a");
        flasherLink.href = FLASHER_URL;
        flasherLink.target = "_blank";
        flasherLink.rel = "noopener";
        flasherLink.textContent = "Halibut Firmware Updater ↗";
        const dumpCode = document.createElement("code");
        dumpCode.textContent = "/dump";
        p.append(
          document.createTextNode(`Configurator loaded the ${rel.source === "remote" ? "exact release-tree" : "compatible"} schema for `),
          reqCode,
          document.createTextNode(". Update right here or via the "),
          flasherLink,
          document.createTextNode(" (export a "),
          dumpCode,
          document.createTextNode(" backup first)."),
        );
      } else {
        strong.textContent = `Using bundled schema for firmware ${rel.requestedVersion}`;
        headRow.append(strong);
        const pathCode = document.createElement("code");
        pathCode.textContent = `releases/${rel.requestedVersion}/schema.json`;
        const resCode = document.createElement("code");
        resCode.textContent = String(rel.resolvedVersion);
        p.append(
          document.createTextNode("No published "),
          pathCode,
          document.createTextNode(" was reachable yet; falling back cleanly to the bundled "),
          resCode,
          document.createTextNode(" schema."),
        );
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
    if (!profile.hasFirmware) {
      $("diff-bar").hidden = true;
      $("diff-review-panel").hidden = true;
      if ($("sticky-save-bar")) $("sticky-save-bar").hidden = true;
      document.body.classList.remove("has-sticky-save-bar");
      return;
    }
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
  async function connectTransport(nextTransport, { port = null, fromLaunchpad = false, fromFlasher = false } = {}) {
    if (busy) return { ok: false, error: "Connection already in progress." };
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

      // Restore cached draft for the detected model if one exists
      const cached = draftsByDevice[state.deviceModel];
      if (cached && draft.device !== state.deviceModel) {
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

        const hasUserPreset =
          draftDirty ||
          draftOrigin === "saved" ||
          draftOrigin === "imported" ||
          draftOrigin === "starter";
        const candidateDraft = draft.device === state.deviceModel
          ? draft
          : filterPresetForDevice(draft, state.deviceModel, state.releaseEntry?.schema || null);
        const diff = computeDiff(candidateDraft, deviceConfig, state.releaseEntry?.schema || null);

        if (hasUserPreset && diff.changes.length > 0) {
          draft = candidateDraft;
          if (!fromFlasher) {
            $("connect-choice-body").textContent =
              `Read ${transport.label} (${profile.name}${deviceShowInfo?.firmware ? `, firmware ${deviceShowInfo.firmware}` : ""}). ` +
              `Your current preset ("${draft.name || "Untitled"}") differs in ${diff.changes.length} ${diff.changes.length === 1 ? "setting" : "settings"}. ` +
              `Start from the device's current settings, or keep your preset to compare and push changes?`;
            $("dialog-connect-choice").showModal();
          }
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
      return {
        ok: true,
        deviceModel: state.deviceModel,
        deviceName: profile.name,
        showInfo: state.showInfo,
        label: transport.label,
      };
    } catch (err) {
      if (transport) {
        try { await transport.disconnect(); } catch {}
        transport = null;
      }
      const message = err?.message || "Connection failed.";
      setConnStatus("", message);
      render();
      return { ok: false, error: message };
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
    const targetPreset = { ...draft, device: activeDeviceId() };
    const validated = validatePreset(targetPreset, deviceConfig, activeReleaseSchema());
    if (!validated.ok) {
      setConnStatus("", `Cannot write: ${validated.errors.join(" ")}`);
      return;
    }
    const { commands } = computeDiff(validated.preset, deviceConfig, activeReleaseSchema());
    if (commands.length === 0) return;
    busy = true;
    $("btn-write-device").disabled = true;
    try {
      const save = $("chk-auto-save-write").checked;
      const { readback, deviceWarnings = [] } = await transport.applyCommands(commands, {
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
      const remaining = computeDiff(validated.preset, deviceConfig, activeReleaseSchema());
      if (remaining.changes.length === 0 && deviceWarnings.length === 0) {
        $("diff-review-panel").hidden = true;
        setConnStatus(`Applied ${commands.length} command${commands.length === 1 ? "" : "s"}${save ? " and saved to flash" : ""}. Verified via /dump read-back.`);
      } else {
        const warnText = deviceWarnings.length ? ` Device warnings: ${deviceWarnings.join(" · ")}.` : "";
        const diffText = remaining.changes.length
          ? ` ${remaining.changes.length} setting${remaining.changes.length === 1 ? "" : "s"} still differ on read-back (may have been clamped or ignored by firmware).`
          : "";
        setConnStatus(`Sent ${commands.length} command${commands.length === 1 ? "" : "s"}${save ? " and saved" : ""}.`, `${diffText}${warnText}`.trim());
      }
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
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".console-quick")) {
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
    const key = savePresetToStorage(check.preset, activeReleaseSchema());
    draft = check.preset;
    draftDirty = false;
    draftOrigin = "saved";
    saveCurrentDraftSlot();
    refreshSavedSelect(key);
    setPresetStatus(`Saved "${draft.name}" (${activeProfile().shortName}) as /dump in this browser.`);
    render();
  });

  $("btn-preset-copy-dump").addEventListener("click", async () => {
    const check = buildValidatedDraft();
    if (!check.ok) { setPresetStatus("", check.errors.join(" ")); return; }
    const script = serializeDumpScript(check.preset, {
      includeSave: false,
      includeHeader: false,
      deviceId: activeDeviceId(),
      releaseSchema: activeReleaseSchema(),
    });
    if (!script) {
      setPresetStatus("", "Include at least one setting, mapping, or message first.");
      return;
    }
    try {
      await navigator.clipboard.writeText(script);
      setPresetStatus("Copied /dump commands to clipboard (ready to paste into any serial terminal).");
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

  $("btn-import-dump-file").addEventListener("click", () => $("file-preset-dump").click());
  $("file-preset-dump").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    $("dialog-import-dump").close();
    await importDroppedFile(file);
  });

  // Export / Import /dump modals
  function getExportDumpScript() {
    return serializeDumpScript(draft, {
      includeSave: $("chk-export-dump-save").checked,
      includeHeader: $("chk-export-dump-header").checked,
      deviceId: activeDeviceId(),
      releaseSchema: activeReleaseSchema(),
    });
  }
  function updateExportDumpPreview() {
    const script = getExportDumpScript();
    const isEmpty = !script.trim();
    $("pre-export-dump").textContent = isEmpty ? "# (No items included in draft yet)" : script;
    $("btn-export-dump-copy").disabled = isEmpty;
    $("btn-export-dump-download").disabled = isEmpty;
  }
  $("btn-preset-export-dump").addEventListener("click", () => {
    updateExportDumpPreview();
    $("dialog-export-dump").showModal();
  });
  $("chk-export-dump-save").addEventListener("change", updateExportDumpPreview);
  $("chk-export-dump-header").addEventListener("change", updateExportDumpPreview);
  $("btn-export-dump-close").addEventListener("click", () => $("dialog-export-dump").close());
  $("btn-export-dump-copy").addEventListener("click", async () => {
    const script = getExportDumpScript();
    if (!script.trim()) return;
    try {
      await navigator.clipboard.writeText(script);
      setPresetStatus("Copied /dump commands to clipboard.");
      $("dialog-export-dump").close();
    } catch {
      setPresetStatus("", "Clipboard copy failed.");
    }
  });
  $("btn-export-dump-download").addEventListener("click", () => {
    const script = getExportDumpScript();
    if (!script.trim()) return;
    downloadText(`${slugify(draft.name)}.halikey.txt`, script + "\n");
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
    deleteSavedPresetFromStorage(storageKey);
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

  for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-include-cat]")) {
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
  const flasherModal = initFlasherModal({
    getTransport: () => transport,
    getDeviceShowInfo: () => deviceShowInfo,
    getActiveReleaseEntry: activeReleaseEntry,
    releaseRegistry,
    getShowAllPorts: () => Boolean($("chk-show-all-ports")?.checked),
    setConnStatus,
    reconnectAfterFlash: (port = null) =>
      connectTransport(new WebSerialTransport(), { port, fromFlasher: true }),
  });
  const openFirmwareFlasher = () => flasherModal.open();

  // Try draft directly in Simulator
  $("btn-try-in-sim").addEventListener("click", () => {
    const devId = activeDeviceId();
    if (virtualDevice.deviceModel !== devId) {
      virtualDevice.setDeviceModel(devId, { now: performance.now() });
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
      if (transport?.kind === "virtual" && transport.connected) {
        try { await transport.disconnect(); } catch {}
      }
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
    openImportDump: openImportDumpModal,
    openFlasher: openFirmwareFlasher,
    importDroppedFile,
    setDeviceContext,
    refreshStickyBar: renderDiffBar,
    refresh: render,
  };
}
