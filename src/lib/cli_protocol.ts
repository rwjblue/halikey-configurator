/**
 * HaliKey Pro / MIDI+ / MIDI Serial CLI command emitter, diff calculator,
 * and /dump + /show parsers (including legacy pre-rewrite HaliKey MIDI detection).
 * Pure DOM-free module.
 */

import {
  DIGITAL_INPUT_IDS,
  KNOB_INPUT_IDS,
  MESSAGE_SLOTS,
  PRESET_SCHEMA,
  SETTING_MAP,
  USB_PID_MIDI,
  USB_PID_PRO,
  createFactoryConfig,
  formatActionLabel,
  formatSettingValue,
  getDeviceMappingInputs,
  getDeviceSettingDefs,
  labelForInput,
  parseDeviceQueryParam,
  validateMapping,
  validateSettingValue,
  valuesEqual,
} from "./model.ts";

const TRUE_TOKENS = new Set(["on", "yes", "true", "1"]);
const FALSE_TOKENS = new Set(["off", "no", "false", "0"]);

export function parseBoolToken(token) {
  if (token === undefined || token === null) return null;
  const s = String(token).trim().toLowerCase();
  if (TRUE_TOKENS.has(s)) return true;
  if (FALSE_TOKENS.has(s)) return false;
  return null;
}

export function formatBoolCommand(val) {
  return val ? "on" : "off";
}

function formatNumber(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

export function commandForSetting(key, value, effectiveSettings = null) {
  switch (key) {
    case "ptttip":
      return `/ptttip ${formatBoolCommand(value)}`;
    case "mode":
      return `/mode ${value}`;
    case "wpm":
    case "wordWpm": {
      const charWpm = key === "wpm" ? value : (effectiveSettings?.wpm ?? SETTING_MAP.wpm.default);
      const wordWpm = key === "wordWpm" ? value : (effectiveSettings?.wordWpm ?? null);
      if (wordWpm !== null && wordWpm !== undefined && wordWpm !== charWpm) {
        return `/wpm ${charWpm} ${wordWpm}`;
      }
      return `/wpm ${charWpm}`;
    }
    case "wpmmin":
      return `/wpmmin ${value}`;
    case "wpmmax":
      return `/wpmmax ${value}`;
    case "weights":
      return `/weights ${formatNumber(value.dah)} ${formatNumber(value.charSpace)} ${formatNumber(value.wordSpace)}`;
    case "swap":
      return `/swap ${formatBoolCommand(value)}`;
    case "amemory":
      return `/amemory ${formatBoolCommand(value)}`;
    case "interrupt":
      return `/interrupt ${formatBoolCommand(value)}`;
    case "swmsg":
      return `/swmsg ${formatBoolCommand(value)}`;
    case "tone":
      return `/tone ${value}`;
    case "sidetone":
      return `/sidetone ${formatBoolCommand(value)}`;
    case "ramp":
      return `/ramp ${value}`;
    case "volmode":
      return `/volmode ${value}`;
    case "pttkey":
      return `/pttkey ${formatBoolCommand(value)}`;
    case "pttlead":
      return `/pttlead ${value}`;
    case "ptthang":
      return `/ptthang ${value}`;
    case "breakin":
      return `/breakin ${formatBoolCommand(value)}`;
    case "led":
      return `/led ${formatBoolCommand(value)}`;
    case "ledbrightness":
      return `/ledbrightness ${value}`;
    case "menutimeout":
      return `/menutimeout ${value}`;
    case "debounce":
      return `/debounce ${value}`;
    case "timing":
      return `/timing ${formatBoolCommand(value)}`;
    case "debug":
      return `/debug ${formatBoolCommand(value)}`;
    default:
      throw new Error(`Unknown setting "${key}"`);
  }
}

export function commandForMapping(inputId, actionId) {
  return `/map ${inputId} ${actionId}`;
}

export function commandForMessage(slot, text) {
  const clean = String(text ?? "").replace(/[\r\n]+/g, " ").trim();
  return clean === "" ? `/msg ${slot} ""` : `/msg ${slot} ${clean}`;
}

/**
 * Compute structured differences between a partial preset and a current device
 * configuration (scoped to the target device's capabilities).
 */
export function computeDiff(preset, currentConfig, releaseSchema = null) {
  const deviceId = currentConfig?.device || preset?.device || "pro";
  const deviceDefs = getDeviceSettingDefs(deviceId, releaseSchema);
  const { all: deviceInputs } = getDeviceMappingInputs(deviceId, releaseSchema);

  const changes = [];
  const commands = [];
  const pSettings = preset?.settings || {};
  const cSettings = currentConfig?.settings || createFactoryConfig(deviceId, releaseSchema).settings;

  const hasWordWpmDef = deviceDefs.some((d) => d.key === "wordWpm");
  const hasWpm = Object.prototype.hasOwnProperty.call(pSettings, "wpm");
  const hasWordWpm = hasWordWpmDef && Object.prototype.hasOwnProperty.call(pSettings, "wordWpm");
  const targetCharWpm = hasWpm ? pSettings.wpm : cSettings.wpm;
  const rawBaseWordWpm = hasWordWpmDef ? (cSettings.wordWpm ?? null) : null;
  const baseWordWpm = rawBaseWordWpm !== null && rawBaseWordWpm !== cSettings.wpm ? rawBaseWordWpm : null;
  const rawTargetWordWpm = hasWordWpm ? pSettings.wordWpm : baseWordWpm;
  const targetWordWpm =
    rawTargetWordWpm !== null && rawTargetWordWpm !== undefined && rawTargetWordWpm < targetCharWpm
      ? rawTargetWordWpm
      : null;
  const wpmChanged =
    targetCharWpm !== cSettings.wpm ||
    targetWordWpm !== baseWordWpm;

  const hasMin = Object.prototype.hasOwnProperty.call(pSettings, "wpmmin");
  const hasMax = Object.prototype.hasOwnProperty.call(pSettings, "wpmmax");
  const minChanged = hasMin && pSettings.wpmmin !== cSettings.wpmmin;
  const maxChanged = hasMax && pSettings.wpmmax !== cSettings.wpmmax;
  const maxFirst = minChanged && maxChanged && pSettings.wpmmax > cSettings.wpmmax;

  const emitted = new Set();

  const pushSettingChange = (def) => {
    const key = def.key;
    const cmd = commandForSetting(key, pSettings[key], { ...cSettings, ...pSettings });
    changes.push({
      kind: "setting",
      key,
      category: def.category,
      label: def.label,
      before: formatSettingValue(key, cSettings[key]),
      after: formatSettingValue(key, pSettings[key]),
      command: cmd,
    });
    if (cmd) commands.push(cmd);
    emitted.add(key);
  };

  for (const def of deviceDefs) {
    const key = def.key;
    if (emitted.has(key)) continue;

    if (key === "wpm" || key === "wordWpm") {
      if (!wpmChanged) {
        emitted.add("wpm");
        emitted.add("wordWpm");
        continue;
      }
      const combinedCmd =
        hasWordWpmDef && targetWordWpm !== null && targetWordWpm !== undefined && targetWordWpm !== targetCharWpm
          ? `/wpm ${targetCharWpm} ${targetWordWpm}`
          : `/wpm ${targetCharWpm}`;
      const beforeText =
        baseWordWpm !== null
          ? `${cSettings.wpm} / ${baseWordWpm} WPM (Farnsworth)`
          : `${cSettings.wpm} WPM`;
      const afterText =
        targetWordWpm !== null
          ? `${targetCharWpm} / ${targetWordWpm} WPM (Farnsworth)`
          : `${targetCharWpm} WPM`;
      changes.push({
        kind: "setting",
        key: "wpm",
        category: "keyer",
        label: hasWordWpmDef ? "Speed & Farnsworth" : def.label,
        before: beforeText,
        after: afterText,
        command: combinedCmd,
      });
      commands.push(combinedCmd);
      emitted.add("wpm");
      emitted.add("wordWpm");
      continue;
    }

    if (key === "wpmmin" && maxFirst) {
      const maxDef = deviceDefs.find((d) => d.key === "wpmmax");
      if (maxDef) pushSettingChange(maxDef);
      pushSettingChange(def);
      continue;
    }

    if (!Object.prototype.hasOwnProperty.call(pSettings, key)) continue;
    if (valuesEqual(pSettings[key], cSettings[key])) continue;
    pushSettingChange(def);
  }

  // Mappings (scoped to device)
  const pMappings = preset?.mappings || {};
  const cMappings = currentConfig?.mappings || createFactoryConfig(deviceId, releaseSchema).mappings;
  for (const inp of deviceInputs) {
    if (!Object.prototype.hasOwnProperty.call(pMappings, inp.id)) continue;
    if (pMappings[inp.id] === cMappings[inp.id]) continue;
    const cmd = commandForMapping(inp.id, pMappings[inp.id]);
    changes.push({
      kind: "mapping",
      key: inp.id,
      category: "mapping",
      label: `Map ${labelForInput(inp.id)}`,
      before: formatActionLabel(inp.id, cMappings[inp.id]),
      after: formatActionLabel(inp.id, pMappings[inp.id]),
      command: cmd,
    });
    commands.push(cmd);
  }

  // Messages
  const pMessages = preset?.messages || {};
  const cMessages = currentConfig?.messages || { "1": "", "2": "", "3": "", "4": "" };
  for (const slot of MESSAGE_SLOTS) {
    if (!Object.prototype.hasOwnProperty.call(pMessages, slot)) continue;
    const before = (cMessages[slot] ?? "").trim();
    const after = (pMessages[slot] ?? "").trim();
    if (before === after) continue;
    const cmd = commandForMessage(slot, after);
    changes.push({
      kind: "message",
      key: `msg${slot}`,
      category: "messages",
      label: `Message ${slot}`,
      before: before || "(empty)",
      after: after || "(cleared)",
      command: cmd,
    });
    commands.push(cmd);
  }

  return { changes, commands };
}

/**
 * Serialize a preset or full config as a pasteable HaliKey /dump script.
 */
export function serializeDumpScript(preset, { includeSave = false, includeHeader = false, deviceId = null, releaseSchema = null } = {}) {
  const dev = deviceId || preset?.device || "pro";
  const deviceDefs = getDeviceSettingDefs(dev, releaseSchema);
  const { all: deviceInputs } = getDeviceMappingInputs(dev, releaseSchema);
  const lines = [];
  if (includeHeader) {
    if (preset?.name) lines.push(`# Name: ${String(preset.name).replace(/[\r\n]+/g, " ").trim()}`);
    lines.push(`# Device: ${dev}`);
    if (preset?.description) {
      lines.push(`# Description: ${String(preset.description).replace(/[\r\n]+/g, " ").trim()}`);
    }
  }
  const s = preset?.settings || {};
  const hasWordWpmDef = deviceDefs.some((d) => d.key === "wordWpm");
  const hasWpm = Object.prototype.hasOwnProperty.call(s, "wpm");
  const hasWordWpm = hasWordWpmDef && Object.prototype.hasOwnProperty.call(s, "wordWpm");
  const hasMin = Object.prototype.hasOwnProperty.call(s, "wpmmin");
  const hasMax = Object.prototype.hasOwnProperty.call(s, "wpmmax");
  const maxFirst = hasMin && hasMax && s.wpmmax > SETTING_MAP.wpmmax.default;

  const emitted = new Set();
  for (const def of deviceDefs) {
    const k = def.key;
    if (emitted.has(k)) continue;
    if (k === "wpm" || k === "wordWpm") {
      if (hasWpm || hasWordWpm) {
        const charWpm = hasWpm ? s.wpm : SETTING_MAP.wpm.default;
        const wordWpm = hasWordWpm ? s.wordWpm : null;
        lines.push(
          hasWordWpmDef && wordWpm !== null && wordWpm !== undefined && wordWpm !== charWpm
            ? `/wpm ${charWpm} ${wordWpm}`
            : `/wpm ${charWpm}`
        );
      }
      emitted.add("wpm");
      emitted.add("wordWpm");
      continue;
    }
    if (k === "wpmmin" && maxFirst) {
      lines.push(commandForSetting("wpmmax", s.wpmmax));
      lines.push(commandForSetting("wpmmin", s.wpmmin));
      emitted.add("wpmmax");
      emitted.add("wpmmin");
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(s, k)) {
      lines.push(commandForSetting(k, s[k]));
      emitted.add(k);
    }
  }

  for (const inp of deviceInputs) {
    if (preset?.mappings && Object.prototype.hasOwnProperty.call(preset.mappings, inp.id)) {
      lines.push(commandForMapping(inp.id, preset.mappings[inp.id]));
    }
  }

  for (const slot of MESSAGE_SLOTS) {
    if (preset?.messages && Object.prototype.hasOwnProperty.call(preset.messages, slot)) {
      lines.push(commandForMessage(slot, preset.messages[slot]));
    }
  }

  if (includeSave) {
    lines.push("/save");
  }
  return lines.join("\n");
}

/**
 * Parse /dump output into a preset object plus inferred device model hints.
 */
export function parseDumpText(
  text,
  { name = "Imported /dump", description = "Imported from HaliKey /dump output.", deviceId = null, releaseSchema = null } = {},
) {
  const settings: Record<string, any> = {};
  const explicitMappings: Record<string, any> = {};
  const messages: Record<string, any> = {};
  const warnings: string[] = [];
  let sawMapDefaults = false;
  let parsedDeviceId = null;
  let headerName = null;
  let headerDescription = null;
  let headerDevice = null;
  let recognizedCount = 0;

  const schemaDefsByKey = (() => {
    const devForDefs = deviceId || "pro";
    if (!releaseSchema) return null;
    return Object.fromEntries(getDeviceSettingDefs(devForDefs, releaseSchema).map((d) => [d.key, d]));
  })();
  const defFor = (key: string) => schemaDefsByKey?.[key] || null;

  const lines = String(text ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const comment = line.replace(/^#+\s*/, "");
      const mName = comment.match(/^(?:Name|HaliKey\s+Preset(?:\s*\([^)]+\))?)\s*:\s*(.+)$/i);
      const mDev = comment.match(/^Device\s*:\s*(.+)$/i);
      const mDesc = comment.match(/^Description\s*:\s*(.+)$/i);
      const mLegacyHeader = comment.match(/^HaliKey\s+preset\s*\(([^)]+)\)\s*:\s*(.+)$/i);
      if (mLegacyHeader) {
        const d = parseDeviceQueryParam(mLegacyHeader[1]);
        if (d && d !== "serial") headerDevice = d;
        headerName = mLegacyHeader[2].trim();
      } else if (mName) {
        headerName = mName[1].trim();
      } else if (mDev) {
        const d = parseDeviceQueryParam(mDev[1]);
        if (d && d !== "serial") headerDevice = d;
      } else if (mDesc) {
        headerDescription = mDesc[1].trim();
      }
      continue;
    }
    line = line.replace(/^[>$]\s*/, "");
    if (!line.startsWith("/")) continue;

    const firstSpace = line.search(/\s/);
    const cmd = (firstSpace === -1 ? line : line.slice(0, firstSpace)).toLowerCase();
    const rest = firstSpace === -1 ? "" : line.slice(firstSpace).trim();
    const args = rest ? rest.split(/\s+/) : [];
    const warn = (msg) => warnings.push(`Line ${i + 1}: ${msg}`);

    switch (cmd) {
      case "/mode": {
        const res = validateSettingValue("mode", (args[0] || "").toLowerCase(), defFor("mode"));
        if (res.ok) { settings.mode = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/wpm": {
        const c = args.length >= 1 ? Number(args[0]) : NaN;
        const resC = validateSettingValue("wpm", c, defFor("wpm"));
        if (!resC.ok) { warn(resC.error); break; }
        settings.wpm = resC.value;
        if (args.length >= 2) {
          const w = Number(args[1]);
          const resW = validateSettingValue("wordWpm", w, defFor("wordWpm"));
          if (!resW.ok) warn(resW.error);
          else settings.wordWpm = resW.value >= resC.value ? null : resW.value;
        } else {
          settings.wordWpm = null;
        }
        recognizedCount++;
        break;
      }
      case "/wpmmin":
      case "/wpmmax":
      case "/tone":
      case "/ramp":
      case "/pttlead":
      case "/ptthang":
      case "/ledbrightness":
      case "/menutimeout": {
        const key = cmd.slice(1);
        const rawNum = args.length >= 1 ? Number(args[0]) : NaN;
        const res = validateSettingValue(key, rawNum, defFor(key));
        if (res.ok) { settings[key] = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/weights": {
        if (args.length < 3) { warn("Expected 3 numbers for /weights."); break; }
        const res = validateSettingValue("weights", {
          dah: Number(args[0]),
          charSpace: Number(args[1]),
          wordSpace: Number(args[2]),
        }, defFor("weights"));
        if (res.ok) { settings.weights = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/volmode": {
        const res = validateSettingValue("volmode", (args[0] || "").toLowerCase(), defFor("volmode"));
        if (res.ok) { settings.volmode = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/debounce": {
        if (args.length < 1) { warn("Expected 'auto' or ms value for /debounce."); break; }
        const tok = args[0].toLowerCase();
        const val = tok === "auto" ? "auto" : Number(tok);
        const res = validateSettingValue("debounce", val, defFor("debounce"));
        if (res.ok) { settings.debounce = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/ptttip":
      case "/swap":
      case "/amemory":
      case "/interrupt":
      case "/swmsg":
      case "/sidetone":
      case "/pttkey":
      case "/breakin":
      case "/led":
      case "/timing":
      case "/debug": {
        const key = cmd.slice(1);
        const b = parseBoolToken(args[0]);
        if (b === null) warn(`Expected on/off value for ${cmd}.`);
        else { settings[key] = b; recognizedCount++; }
        break;
      }
      case "/map": {
        if (args.length === 1 && args[0].toLowerCase() === "defaults") {
          sawMapDefaults = true;
          for (const k of Object.keys(explicitMappings)) delete explicitMappings[k];
          recognizedCount++;
          break;
        }
        if (args.length < 2) { warn("Expected input and action for /map."); break; }
        const rawInput = args[0].toLowerCase().replace(/^paddles-/, "paddle-");
        const act = args[1].toLowerCase();
        const res = validateMapping(rawInput, act);
        if (res.ok) { explicitMappings[rawInput] = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/msg": {
        const slot = args[0];
        if (!MESSAGE_SLOTS.includes(slot)) { warn(`Invalid /msg slot "${slot}".`); break; }
        if (args.length < 2) { warn(`Expected message text or "" to clear /msg ${slot}.`); break; }
        const idx = rest.indexOf(slot);
        let body = rest.slice(idx + slot.length).trim();
        if (body === '""' || body === "''") body = "";
        else if (/^"[^"]*"$/.test(body) || /^'[^']*'$/.test(body)) {
          body = body.slice(1, -1);
        }
        messages[slot] = body;
        recognizedCount++;
        break;
      }
      case "/id": {
        if (args[0]) parsedDeviceId = args[0].toUpperCase();
        break;
      }
      case "/save":
      case "/dump":
      case "/show":
      case "/help":
        break;
      default:
        warn(`Unrecognized command "${cmd}".`);
    }
  }

  // Infer device model if not explicitly provided, distinguishing explicit vs ambiguous dumps
  const PRO_ONLY_SETTINGS = ["mode", "wpmmin", "wpmmax", "amemory", "swmsg", "tone", "sidetone", "ramp", "volmode", "menutimeout"];
  const PRO_ONLY_INPUTS = ["ptt-tip", "ptt-ring", "ptt-sleeve", "ohis-ptt", "button-1", "button-2", "button-3", "button-4", "usb-knob", "morse-knob", "speed-knob"];

  let inferredDevice = deviceId || headerDevice || null;
  let inferredConfidence = (deviceId || headerDevice) ? "explicit" : "ambiguous";
  if (!inferredDevice) {
    const hasProOnly =
      PRO_ONLY_SETTINGS.some((k) => Object.prototype.hasOwnProperty.call(settings, k)) ||
      PRO_ONLY_INPUTS.some((k) => Object.prototype.hasOwnProperty.call(explicitMappings, k));
    if (hasProOnly) {
      inferredDevice = "pro";
      inferredConfidence = "explicit";
    } else if (Object.prototype.hasOwnProperty.call(settings, "ptttip")) {
      inferredDevice = "midi";
      inferredConfidence = "explicit";
    } else if (Object.prototype.hasOwnProperty.call(explicitMappings, "paddle-sleeve")) {
      inferredDevice = "midi-plus";
      inferredConfidence = "explicit";
    } else {
      inferredDevice = null;
      inferredConfidence = "ambiguous";
    }
  }

  // Only backfill `/map defaults` after device inference so MIDI/MIDI+ dumps never synthesize Pro inputs
  const mappings: Record<string, any> = {};
  if (sawMapDefaults && inferredDevice) {
    const { all } = getDeviceMappingInputs(inferredDevice, releaseSchema);
    for (const inp of all) mappings[inp.id] = inp.defaultAction;
  }
  Object.assign(mappings, explicitMappings);

  return {
    preset: {
      schema: PRESET_SCHEMA,
      device: inferredDevice || "pro",
      name: headerName || name,
      description: headerDescription ?? description,
      settings,
      mappings,
      messages,
    },
    inferredDevice,
    inferredConfidence,
    deviceId: parsedDeviceId,
    recognizedCount,
    warnings,
  };
}

/**
 * Parse /show output to detect hardware model (pro, midi-plus, midi),
 * firmware version, legacy pre-rewrite MIDI firmware, device ID, and
 * boot-disabled inputs.
 */
export function parseShowText(text, { usbPid = null, dumpParsed = null } = {}) {
  const raw = String(text ?? "");
  const info = {
    raw,
    deviceModel: null, // "pro" | "midi-plus" | "midi"
    legacyFirmware: false,
    firmware: null,
    hardware: null,
    deviceId: null,
    built: null,
    hash: null,
    disabledInputs: [],
    legacySettings: null,
  };

  // Match "HaliKey Pro firmware 2026-12-17.0", "HaliKey MIDI+ firmware ...", "HaliKey MIDI firmware ..."
  const headerFwMatch = raw.match(/HaliKey\s+(Pro|MIDI\+|MIDI)\s+firmware\s+([^\r\n]+)/i);
  const fwMatch = raw.match(/(?:firmware|fw)\s*(?:version)?\s*[:=]\s*([^\r\n]+)/i);
  if (headerFwMatch) {
    const modelTok = headerFwMatch[1].toLowerCase();
    info.deviceModel = modelTok === "pro" ? "pro" : modelTok === "midi+" ? "midi-plus" : "midi";
    info.firmware = headerFwMatch[2].trim();
  } else if (fwMatch) {
    info.firmware = fwMatch[1].trim();
  }

  // Strip indented stored-message preview lines (`  1: ...` .. `  4: ...`) so user message text
  // cannot spoof `Serial number:`, `Device ID:`, or `Inputs disabled:` matches.
  const sanitized = raw.replace(/^[ \t]+[1-4]\s*:[^\r\n]*$/gm, "");

  const hwMatch = sanitized.match(/(?:hardware|hw|board)\s*(?:version|rev)?\s*[:=]\s*([^\r\n]+)/i);
  if (hwMatch) info.hardware = hwMatch[1].trim();

  const idMatch = sanitized.match(/(?:serial\s*number|device\s*id|id)\s*[:=]\s*([A-Za-z0-9]{4})\b/i);
  if (idMatch) info.deviceId = idMatch[1].toUpperCase();

  // Detect pre-rewrite original HaliKey MIDI firmware:
  // "Built: Jun 23 2026 14:31:22  Hash: 4841597"
  const builtMatch = raw.match(/Built\s*:\s*([^\r\n]+?)(?:\s+Hash\s*:\s*([A-Fa-f0-9]+))?$/im);
  if (builtMatch) {
    info.built = builtMatch[1].trim();
    if (builtMatch[2]) info.hash = builtMatch[2].trim();
    if (!info.firmware) {
      info.legacyFirmware = true;
      info.firmware = `Original (${info.built})`;
      info.deviceModel = "midi";
      // Parse legacy key/value flags if present
      const legacy = {};
      for (const [label, key] of [["LEDs", "led"], ["Timing", "timing"], ["PTT", "ptttip"]]) {
        const m = raw.match(new RegExp(`^\\s*${label}\\s*:\\s*(On|Off)`, "im"));
        if (m) legacy[key] = m[1].toLowerCase() === "on";
      }
      if (Object.keys(legacy).length > 0) info.legacySettings = legacy;
    }
  }

  // Refine midi vs midi-plus using Hardware line or /dump clues.
  // Note: HaliKey MIDI and Pro can share PID 0x10CD, so prefer /dump clues over PID.
  if (!info.deviceModel) {
    if (dumpParsed?.inferredDevice) info.deviceModel = dumpParsed.inferredDevice;
    else if (usbPid === USB_PID_MIDI) info.deviceModel = "midi";
  }
  if (info.deviceModel === "midi") {
    const hwSaysPlus = info.hardware && /midi\+/i.test(info.hardware);
    const dumpHasSleeve = Boolean(dumpParsed?.preset?.mappings && Object.prototype.hasOwnProperty.call(dumpParsed.preset.mappings, "paddle-sleeve"));
    const dumpHasPttTip = Boolean(dumpParsed?.preset?.settings && Object.prototype.hasOwnProperty.call(dumpParsed.preset.settings, "ptttip"));
    if (hwSaysPlus || (dumpHasSleeve && !dumpHasPttTip)) {
      info.deviceModel = "midi-plus";
    }
  }

  const disabledMatch = sanitized.match(/inputs?\s+disabled\s*:\s*([^\r\n]+)/i);
  if (disabledMatch) {
    const val = disabledMatch[1].trim();
    if (val && !/^none$/i.test(val)) {
      info.disabledInputs = val
        .split(/[,\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => DIGITAL_INPUT_IDS.includes(s) || KNOB_INPUT_IDS.includes(s));
    }
  }

  return info;
}

/**
 * Parse the machine-readable `/status` (`status_begin` ... `status_end`) output
 * emitted by unified HaliKey firmware (`2026-12-21.0`+).
 * Returns null if no `status_begin` block is present.
 */
export function parseStatusText(text) {
  const raw = String(text ?? "");
  const m = raw.match(/status_begin\r?\n([\s\S]*?)\r?\nstatus_end/);
  if (!m) return null;
  const fields: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (key) fields[key] = val;
  }
  const product = parseDeviceQueryParam(fields.product || "") || null;
  const inputs = (fields.inputs || "").split(",").map((s) => s.trim()).filter(Boolean);
  const inputsDisabled = (fields.inputs_disabled || "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    product,
    hardware: fields.hw || null,
    firmware: fields.fw || null,
    usbName: fields.usb_name || null,
    deviceId: fields.usb_serial ? fields.usb_serial.toUpperCase() : null,
    usbPid: fields.usb_pid ? Number.parseInt(fields.usb_pid, 16) : null,
    inputs,
    inputsDisabled,
    settingsDirty: fields.settings_dirty === "1",
    fields,
  };
}
