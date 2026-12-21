/**
 * Configurator & Presets controller (inspired by FT-891 Open Firmware presets,
 * styled for Halibut Electronics HaliKey Pro).
 */

import {
  ALL_MAPPING_INPUTS,
  DIGITAL_ACTIONS,
  DIGITAL_INPUTS,
  KEYER_MODES,
  KNOB_ACTIONS,
  KNOB_INPUTS,
  KNOB_INPUT_IDS,
  MESSAGE_SLOTS,
  PRESET_MAX_BYTES,
  PRESET_SCHEMA,
  SETTING_DEFS,
  SETTING_MAP,
  VOLUME_MODES,
  collectConfigWarnings,
  countIncludedItems,
  createDefaultMappings,
  createEmptyPreset,
  createFactoryConfig,
  createFullPresetFromConfig,
  resolveEffectiveConfig,
  validatePreset,
  valuesEqual,
} from "./model.js";
import {
  computeDiff,
  parseDumpText,
  serializeDumpScript,
} from "./cli_protocol.js";
import { BUILTIN_PRESETS } from "./presets_builtin.js";
import { COMMON_PROSIGNS, encodeMorseDisplay, estimateMessageDurationMs } from "./sim/morse.js";
import { createHardwarePanel } from "./panel_svg.js";
import { renderTrrsDiagrams } from "./trrs_diagram.js";
import { VirtualTransport, WebSerialTransport, isWebSerialSupported } from "./transport.js";

const STORAGE_PREFIX = "halikey-pro-preset-v1:";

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
  return (name || "halikey-pro-preset")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "halikey-pro-preset";
}

export function initConfigurator({ virtualDevice, audioEngine, onSwitchView, onConnectionChange }) {
  let draft = clonePreset(BUILTIN_PRESETS[0]);
  let draftDirty = false;
  let transport = null;
  let deviceConfig = null;
  let deviceShowInfo = null;
  let rawShowText = "";
  let rawDumpText = "";
  let parseWarnings = [];
  let busy = false;
  let focusedInputId = null;

  const panel = createHardwarePanel($("config-panel-mount"), {
    mode: "configurator",
    onSelect: (target) => {
      if (target === "keyer") {
        $("sec-keyer").scrollIntoView({ behavior: "smooth" });
      } else if (target === "audio") {
        $("sec-audio").scrollIntoView({ behavior: "smooth" });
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

  // WebSerial feature notice
  if (!isWebSerialSupported()) {
    $("btn-connect-usb").disabled = true;
    $("webserial-support-note").textContent = "USB WebSerial requires Chrome or Edge on desktop. Offline presets & Virtual HaliKey Pro work in every browser.";
  } else {
    $("webserial-support-note").textContent = "WebSerial ready (Chrome/Edge).";
  }

  // Populate built-in presets dropdown
  const builtinSelect = $("select-builtin");
  for (const p of BUILTIN_PRESETS) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name;
    builtinSelect.append(opt);
  }

  function setConnStatus(msg, err = "") {
    $("conn-status").textContent = msg;
    $("conn-error").textContent = err;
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
    const items = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        items.push(k.slice(STORAGE_PREFIX.length));
      }
    }
    return items.sort((a, b) => a.localeCompare(b));
  }

  function refreshSavedSelect(selectName = null) {
    const sel = $("select-saved");
    const prev = selectName ?? sel.value;
    sel.textContent = "";
    const names = listSavedPresets();
    if (names.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "(No presets saved yet)";
      sel.append(opt);
      $("btn-open-saved").disabled = true;
      $("btn-delete-saved").disabled = true;
      return;
    }
    for (const n of names) {
      const opt = document.createElement("option");
      opt.value = n;
      opt.textContent = n;
      sel.append(opt);
    }
    if (names.includes(prev)) sel.value = prev;
    $("btn-open-saved").disabled = false;
    $("btn-delete-saved").disabled = false;
  }

  function getBaseConfig() {
    return deviceConfig ?? createFactoryConfig();
  }

  function getEffectiveConfig() {
    return resolveEffectiveConfig(draft, getBaseConfig());
  }

  function markDraftModified(msg = "") {
    draftDirty = true;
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

  // --- Rendering ---
  function renderHeaderAndPresets() {
    $("preset-name").value = draft.name || "";
    $("preset-desc").value = draft.description || "";
    const count = countIncludedItems(draft);
    $("draft-badge").textContent = `${draftDirty ? "Unsaved" : "Ready"} · ${draft.name || "Untitled"} (${count} included)`;
    $("preset-scope-note").textContent = count === 0
      ? "Blank partial preset — check any settings, mappings, or messages below to include them."
      : `${count} item${count === 1 ? "" : "s"} included in this preset. Omitted items are left unchanged when applied to a device.`;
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
    const s = effective.settings;
    const modeLabel = KEYER_MODES.find((m) => m.id === s.mode)?.oledLabel ?? s.mode;
    const knobPos = (s.wpm - s.wpmmin) / Math.max(1, s.wpmmax - s.wpmmin);
    const msgs = {};
    for (const slot of MESSAGE_SLOTS) {
      msgs[slot] = (effective.messages[slot] || "").trim() ? "blue" : "off";
    }
    panel.update({
      oled: {
        topLeft: deviceShowInfo?.deviceId ? `HaliKey Pro` : "HaliKey Pro",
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
  }

  function renderMappingGrid(container, inputs, actionsList, effective) {
    container.textContent = "";
    for (const inp of inputs) {
      const included = Object.prototype.hasOwnProperty.call(draft.mappings, inp.id);
      const val = included ? draft.mappings[inp.id] : effective.mappings[inp.id];
      const changed = Boolean(deviceConfig && included && draft.mappings[inp.id] !== deviceConfig.mappings[inp.id]);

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
      incLabel.className = "inline-check small";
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
    const defs = SETTING_DEFS.filter((d) => d.category === category);
    for (const def of defs) {
      const included = Object.prototype.hasOwnProperty.call(draft.settings, def.key);
      const val = included ? draft.settings[def.key] : effective.settings[def.key];
      const changed = Boolean(deviceConfig && included && !valuesEqual(draft.settings[def.key], deviceConfig.settings[def.key]));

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
      meta.textContent = def.menu ? `${def.command} · ${def.menu}` : `${def.command} · Serial only`;
      titleWrap.append(title, meta);

      const incLabel = document.createElement("label");
      incLabel.className = "inline-check small";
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
          if (def.key === "wpmmin" && n >= effective.settings.wpmmax) n = effective.settings.wpmmax - 1;
          if (def.key === "wpmmax" && n <= effective.settings.wpmmin) n = effective.settings.wpmmin + 1;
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
    const container = $("messages-editor");
    container.textContent = "";
    for (const slot of MESSAGE_SLOTS) {
      const included = Object.prototype.hasOwnProperty.call(draft.messages, slot);
      const text = included ? draft.messages[slot] : (effective.messages[slot] || "");
      const changed = Boolean(deviceConfig && included && (draft.messages[slot] || "").trim() !== (deviceConfig.messages[slot] || "").trim());

      const card = document.createElement("div");
      card.className = `msg-card${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}`;

      const head = document.createElement("div");
      head.className = "row spread";
      const durMs = estimateMessageDurationMs(text, effective.settings);
      const durSec = durMs > 0 ? `${(durMs / 1000).toFixed(1)}s @ ${effective.settings.wpm} WPM` : "Empty";
      const title = document.createElement("div");
      title.innerHTML = `<strong>Message ${slot}</strong> <span class="small muted mono">(/msg ${slot} · ${durSec})</span>`;

      const incLabel = document.createElement("label");
      incLabel.className = "inline-check small";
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
      inp.placeholder = `e.g. cq pota de n1rwj n1rwj k`;
      inp.value = text;
      inp.addEventListener("input", () => {
        draft.messages[slot] = inp.value;
        draftDirty = true;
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
        audioEngine.previewMessage(inp.value, effective.settings);
      });

      const devPlayBtn = document.createElement("button");
      devPlayBtn.type = "button";
      devPlayBtn.className = "btn btn-ghost btn-sm";
      devPlayBtn.textContent = "/playmsg";
      devPlayBtn.title = "Play this message in connected HaliKey Pro headphones (does not key MIDI)";
      devPlayBtn.disabled = !transport?.connected || busy;
      devPlayBtn.addEventListener("click", async () => {
        try {
          await transport.sendCommand(`/playmsg ${slot}`);
        } catch (err) {
          setConnStatus("", err.message);
        }
      });

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-ghost btn-sm";
      clearBtn.textContent = "Clear";
      clearBtn.addEventListener("click", () => includeMessage(slot, ""));

      inputRow.append(inp, playLocalBtn, devPlayBtn, clearBtn);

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
    const connected = Boolean(transport?.connected && deviceConfig);
    $("diff-bar").hidden = !connected;
    if (!connected) {
      $("diff-review-panel").hidden = true;
      return;
    }

    const { changes, commands } = computeDiff(draft, deviceConfig);
    if (changes.length === 0) {
      $("diff-summary").textContent = "Draft matches connected HaliKey Pro (no pending changes).";
      $("btn-toggle-review").disabled = true;
      $("diff-review-panel").hidden = true;
    } else {
      $("diff-summary").textContent = `${changes.length} pending ${changes.length === 1 ? "change" : "changes"} (${commands.length} serial ${commands.length === 1 ? "command" : "commands"})`;
      $("btn-toggle-review").disabled = false;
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
    $("conn-disconnected-actions").hidden = connected;
    $("conn-connected-actions").hidden = !connected;
    $("usb-extra-row").hidden = connected;
    $("btn-console-send").disabled = !connected || busy;
    $("btn-set-device-id").disabled = !connected || busy;
    $("btn-device-reboot").disabled = !connected || busy;
    $("btn-device-wipe").disabled = !connected || busy;
    for (const btn of document.querySelectorAll(".console-quick")) {
      btn.disabled = !connected || busy;
    }

    const infoStrip = $("device-info-strip");
    if (connected) {
      infoStrip.hidden = false;
      const parts = [
        `Connected: ${transport.label}`,
        deviceShowInfo?.firmware ? `Firmware: ${deviceShowInfo.firmware}` : null,
        deviceShowInfo?.hardware ? `Hardware: ${deviceShowInfo.hardware}` : null,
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

    const warnBox = $("device-parse-warnings");
    if (connected && parseWarnings.length > 0) {
      warnBox.hidden = false;
      warnBox.innerHTML = "";
      const strong = document.createElement("strong");
      strong.textContent = `Some /dump lines were not recognized (${parseWarnings.length})`;
      const p = document.createElement("div");
      p.textContent = parseWarnings.slice(0, 5).join(" · ") + (parseWarnings.length > 5 ? ` (+${parseWarnings.length - 5} more)` : "") +
        " — Click \"Copy bench transcript\" above so we can update the parser for this firmware version.";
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
    const effective = getEffectiveConfig();
    renderHeaderAndPresets();
    renderWarnings(effective);
    renderEnclosure(effective);
    renderMappingGrid($("mapping-jacks-grid"), DIGITAL_INPUTS.filter((i) => i.group !== "buttons"), DIGITAL_ACTIONS, effective);
    renderMappingGrid($("mapping-buttons-grid"), DIGITAL_INPUTS.filter((i) => i.group === "buttons"), DIGITAL_ACTIONS, effective);
    renderMappingGrid($("mapping-knobs-grid"), KNOB_INPUTS, KNOB_ACTIONS, effective);
    renderTrrsDiagrams($("trrs-diagram-mount"), effective.mappings);
    renderCategorySettings("keyer", $("settings-keyer"), effective);
    renderCategorySettings("audio", $("settings-audio"), effective);
    renderCategorySettings("ptt", $("settings-ptt"), effective);
    renderCategorySettings("device", $("settings-device"), effective);
    renderMessages(effective);
    renderConnectionControls();
    renderDiffBar();
  }

  // --- Connection Lifecycle ---
  async function connectTransport(nextTransport) {
    if (busy) return;
    busy = true;
    setConnStatus("Connecting and reading device settings…");
    renderConnectionControls();
    try {
      await nextTransport.connect({ showAllPorts: $("chk-show-all-ports").checked });
      transport = nextTransport;
      transport.onLog(({ dir, text }) => appendConsoleLog(dir, text));
      transport.onDisconnect((reason) => {
        transport = null;
        deviceConfig = null;
        deviceShowInfo = null;
        rawShowText = "";
        rawDumpText = "";
        parseWarnings = [];
        setConnStatus(reason || "Disconnected.");
        render();
      });

      const state = await transport.readDeviceState();
      deviceConfig = state.config;
      deviceShowInfo = state.showInfo;
      rawShowText = state.rawShow;
      rawDumpText = state.rawDump;
      parseWarnings = state.warnings;
      const warnSuffix = state.warnings.length ? ` (${state.warnings.length} unrecognized /dump lines — see notice above)` : "";
      setConnStatus(`Connected to ${transport.label} · read ${state.recognizedCount} command entries.${warnSuffix}`);

      // Offer FT-891-style choice if user already edited a draft, else load directly
      const diff = computeDiff(draft, deviceConfig);
      if (draftDirty || diff.changes.length > 0) {
        $("connect-choice-body").textContent =
          `Read ${transport.label}${deviceShowInfo?.firmware ? ` (firmware ${deviceShowInfo.firmware})` : ""}. ` +
          `Your current draft differs in ${diff.changes.length} ${diff.changes.length === 1 ? "setting" : "settings"}. ` +
          `Start from the device's current settings, or keep your draft to compare and push changes?`;
        $("dialog-connect-choice").showModal();
      } else {
        draft = createFullPresetFromConfig(deviceConfig, `Device ${deviceShowInfo?.deviceId || ""}`.trim(), "Read from connected HaliKey Pro.");
        draftDirty = false;
      }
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
  $("btn-connect-virtual").addEventListener("click", () => connectTransport(new VirtualTransport(virtualDevice)));

  $("btn-choice-start").addEventListener("click", () => {
    $("dialog-connect-choice").close();
    if (deviceConfig) {
      draft = createFullPresetFromConfig(deviceConfig, `Device ${deviceShowInfo?.deviceId || ""}`.trim(), "Read from connected HaliKey Pro.");
      draftDirty = false;
      setPresetStatus("Loaded current settings from connected HaliKey Pro.");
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
    setConnStatus("Reading settings from HaliKey Pro…");
    try {
      const state = await transport.readDeviceState();
      deviceConfig = state.config;
      deviceShowInfo = state.showInfo;
      rawShowText = state.rawShow;
      rawDumpText = state.rawDump;
      parseWarnings = state.warnings;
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
    const sections = [
      `# HaliKey Pro Bench Transcript (${transport.label})`,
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
    ];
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
    draft = createFullPresetFromConfig(deviceConfig, `Device ${deviceShowInfo?.deviceId || ""}`.trim(), "Reverted to connected device.");
    draftDirty = false;
    setPresetStatus("Reverted draft to match connected HaliKey Pro.");
    render();
  });

  $("btn-toggle-review").addEventListener("click", () => {
    const panelEl = $("diff-review-panel");
    panelEl.hidden = !panelEl.hidden;
  });

  $("chk-auto-save-write").addEventListener("change", () => renderDiffBar());

  $("btn-write-device").addEventListener("click", async () => {
    if (!transport?.connected || !deviceConfig || busy) return;
    const { commands } = computeDiff(draft, deviceConfig);
    if (commands.length === 0) return;
    busy = true;
    $("btn-write-device").disabled = true;
    try {
      const save = $("chk-auto-save-write").checked;
      const { readback } = await transport.applyCommands(commands, {
        save,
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
      // Refresh device state so UI reflects any partial commands sent before the error
      if (transport?.connected) {
        try {
          const state = await transport.readDeviceState();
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

  $("btn-preset-save").addEventListener("click", () => {
    const check = validatePreset(draft, getBaseConfig());
    if (!check.ok) {
      setPresetStatus("", check.errors.join(" "));
      return;
    }
    if (countIncludedItems(check.preset) === 0) {
      setPresetStatus("", "Include at least one setting, mapping, or message before saving.");
      return;
    }
    localStorage.setItem(STORAGE_PREFIX + check.preset.name, JSON.stringify(check.preset, null, 2));
    draft = check.preset;
    draftDirty = false;
    refreshSavedSelect(draft.name);
    setPresetStatus(`Saved "${draft.name}" in this browser.`);
    render();
  });

  $("btn-preset-export-json").addEventListener("click", () => {
    const check = validatePreset(draft, getBaseConfig());
    if (!check.ok) { setPresetStatus("", check.errors.join(" ")); return; }
    downloadText(`${slugify(check.preset.name)}.halikey-pro.json`, JSON.stringify(check.preset, null, 2) + "\n", "application/json");
    setPresetStatus(`Exported ${slugify(check.preset.name)}.halikey-pro.json.`);
  });

  $("btn-preset-copy-json").addEventListener("click", async () => {
    const check = validatePreset(draft, getBaseConfig());
    if (!check.ok) { setPresetStatus("", check.errors.join(" ")); return; }
    try {
      await navigator.clipboard.writeText(JSON.stringify(check.preset, null, 2));
      setPresetStatus("Copied preset JSON to clipboard.");
    } catch {
      setPresetStatus("", "Could not write to clipboard.");
    }
  });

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
      const parsed = JSON.parse(await file.text());
      const check = validatePreset(parsed, getBaseConfig());
      if (!check.ok) {
        setPresetStatus("", check.errors.join(" "));
        return;
      }
      draft = check.preset;
      draftDirty = true;
      setPresetStatus(`Imported JSON preset "${draft.name}" (${countIncludedItems(draft)} items).`);
      render();
    } catch (err) {
      setPresetStatus("", `Invalid JSON: ${err.message}`);
    }
  });

  // Export / Import /dump modals
  function updateExportDumpPreview() {
    const includeSave = $("chk-export-dump-save").checked;
    const script = serializeDumpScript(draft, { includeSave, includeHeader: true });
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

  $("btn-preset-import-dump").addEventListener("click", () => {
    $("import-dump-error").textContent = "";
    $("textarea-import-dump").value = "";
    $("dialog-import-dump").showModal();
  });
  $("btn-import-dump-cancel").addEventListener("click", () => $("dialog-import-dump").close());
  $("btn-import-dump-apply").addEventListener("click", () => {
    const raw = $("textarea-import-dump").value;
    const res = parseDumpText(raw, { name: "Imported /dump" });
    if (res.recognizedCount === 0) {
      $("import-dump-error").textContent = "No recognized HaliKey Pro /commands found.";
      return;
    }
    draft = res.preset;
    draftDirty = true;
    $("dialog-import-dump").close();
    const warnMsg = res.warnings.length ? ` (${res.warnings.length} line warnings ignored)` : "";
    setPresetStatus(`Imported ${res.recognizedCount} commands from /dump${warnMsg}.`);
    render();
  });

  // Load built-in / saved / blank presets
  $("btn-load-builtin").addEventListener("click", () => {
    const found = BUILTIN_PRESETS.find((p) => p.id === builtinSelect.value);
    if (!found) return;
    draft = clonePreset(found);
    delete draft.id;
    draftDirty = false;
    setPresetStatus(`Loaded starter preset "${draft.name}".`);
    render();
  });

  $("btn-open-saved").addEventListener("click", () => {
    const name = $("select-saved").value;
    if (!name) return;
    const raw = localStorage.getItem(STORAGE_PREFIX + name);
    if (!raw) return;
    const check = validatePreset(JSON.parse(raw), getBaseConfig());
    if (!check.ok) { setPresetStatus("", check.errors.join(" ")); return; }
    draft = check.preset;
    draftDirty = false;
    setPresetStatus(`Opened saved preset "${draft.name}".`);
    render();
  });

  $("btn-delete-saved").addEventListener("click", () => {
    const name = $("select-saved").value;
    if (!name) return;
    localStorage.removeItem(STORAGE_PREFIX + name);
    refreshSavedSelect();
    setPresetStatus(`Deleted "${name}" from browser storage.`);
  });

  $("btn-preset-empty").addEventListener("click", () => {
    draft = createEmptyPreset("Partial Preset", "Only selected settings will be changed.");
    draftDirty = true;
    setPresetStatus("Started blank partial preset (all items set to Leave alone).");
    render();
  });

  // Section bulk buttons
  $("btn-map-include-all").addEventListener("click", () => {
    const eff = getEffectiveConfig();
    for (const inp of ALL_MAPPING_INPUTS) draft.mappings[inp.id] = eff.mappings[inp.id];
    markDraftModified("Included all input and knob mappings.");
  });
  $("btn-map-reset-defaults").addEventListener("click", () => {
    const defs = createDefaultMappings();
    for (const inp of ALL_MAPPING_INPUTS) draft.mappings[inp.id] = defs[inp.id];
    markDraftModified("Reset all mappings to factory defaults.");
  });

  for (const btn of document.querySelectorAll("[data-include-cat]")) {
    btn.addEventListener("click", () => {
      const cat = btn.dataset.includeCat;
      const eff = getEffectiveConfig();
      for (const def of SETTING_DEFS.filter((d) => d.category === cat)) {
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
    audioEngine.beep(eff.settings.tone, eff.settings.ramp, 240);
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
    if (transport.kind === "webserial") {
      transport.expectDisconnect("HaliKey Pro is rebooting — click Connect over USB once it finishes starting up.");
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
    if (!window.confirm("Factory reset (/wipe) erases all settings and messages on the connected HaliKey Pro. Continue?")) return;
    if (transport.kind === "webserial") {
      transport.expectDisconnect("Factory reset sent (/wipe). HaliKey Pro is rebooting — reconnect over USB once it finishes starting up.");
    }
    try {
      await transport.sendCommand("/wipe");
      if (transport?.connected) {
        const state = await transport.readDeviceState();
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

  // Try draft directly in Simulator
  $("btn-try-in-sim").addEventListener("click", () => {
    const eff = getEffectiveConfig();
    const script = serializeDumpScript(eff, { includeSave: true });
    for (const line of script.split("\n")) {
      if (line.trim()) virtualDevice.execCommand(line.trim(), performance.now());
    }
    onSwitchView("simulator");
  });

  refreshSavedSelect();
  render();

  return {
    connectVirtual: () => connectTransport(new VirtualTransport(virtualDevice)),
    refresh: render,
  };
}
