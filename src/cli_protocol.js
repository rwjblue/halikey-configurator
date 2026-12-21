/**
 * HaliKey Pro Serial CLI command emitter, diff calculator, and /dump + /show
 * parsers. Pure DOM-free module.
 *
 * Follows HaliKey Pro User's Guide Sections 9 and 10.3–10.7.
 */

import {
  ALL_MAPPING_INPUTS,
  DIGITAL_INPUT_IDS,
  KNOB_INPUT_IDS,
  MESSAGE_SLOTS,
  PRESET_SCHEMA,
  SETTING_DEFS,
  SETTING_MAP,
  createFactoryConfig,
  formatActionLabel,
  formatSettingValue,
  labelForInput,
  validateMapping,
  validateSettingValue,
  valuesEqual,
} from "./model.js";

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

/**
 * Emit the CLI command for a single setting key (excluding combined wpm/wordWpm
 * which is handled together by settingCommandFor).
 */
export function commandForSetting(key, value, effectiveSettings = null) {
  switch (key) {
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
 * configuration (or factory defaults), along with the ordered CLI commands to
 * apply only the changed items.
 */
export function computeDiff(preset, currentConfig) {
  const changes = [];
  const commands = [];
  const pSettings = preset?.settings || {};
  const cSettings = currentConfig?.settings || createFactoryConfig().settings;

  // Handle wpm + wordWpm together since both map to /wpm.
  const hasWpm = Object.prototype.hasOwnProperty.call(pSettings, "wpm");
  const hasWordWpm = Object.prototype.hasOwnProperty.call(pSettings, "wordWpm");
  const targetCharWpm = hasWpm ? pSettings.wpm : cSettings.wpm;
  const targetWordWpm = hasWordWpm ? pSettings.wordWpm : cSettings.wordWpm;
  const wpmChanged =
    (hasWpm && pSettings.wpm !== cSettings.wpm) ||
    (hasWordWpm && pSettings.wordWpm !== cSettings.wordWpm);

  // Order wpmmin and wpmmax safely so neither transiently violates min < max.
  const hasMin = Object.prototype.hasOwnProperty.call(pSettings, "wpmmin");
  const hasMax = Object.prototype.hasOwnProperty.call(pSettings, "wpmmax");
  const minChanged = hasMin && pSettings.wpmmin !== cSettings.wpmmin;
  const maxChanged = hasMax && pSettings.wpmmax !== cSettings.wpmmax;
  const maxFirst = minChanged && maxChanged && pSettings.wpmmax > cSettings.wpmmax;

  const emitted = new Set();

  const pushSettingChange = (key, customCmd = null) => {
    const def = SETTING_MAP[key];
    const cmd = customCmd ?? commandForSetting(key, pSettings[key], { ...cSettings, ...pSettings });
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

  for (const def of SETTING_DEFS) {
    const key = def.key;
    if (emitted.has(key)) continue;

    if (key === "wpm" || key === "wordWpm") {
      if (!wpmChanged) {
        emitted.add("wpm");
        emitted.add("wordWpm");
        continue;
      }
      const combinedCmd =
        targetWordWpm !== null && targetWordWpm !== undefined && targetWordWpm !== targetCharWpm
          ? `/wpm ${targetCharWpm} ${targetWordWpm}`
          : `/wpm ${targetCharWpm}`;
      const beforeText =
        cSettings.wordWpm !== null && cSettings.wordWpm !== undefined && cSettings.wordWpm !== cSettings.wpm
          ? `${cSettings.wpm} / ${cSettings.wordWpm} WPM (Farnsworth)`
          : `${cSettings.wpm} WPM`;
      const afterText =
        targetWordWpm !== null && targetWordWpm !== undefined && targetWordWpm !== targetCharWpm
          ? `${targetCharWpm} / ${targetWordWpm} WPM (Farnsworth)`
          : `${targetCharWpm} WPM`;
      changes.push({
        kind: "setting",
        key: "wpm",
        category: "keyer",
        label: "Speed & Farnsworth",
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
      pushSettingChange("wpmmax");
      pushSettingChange("wpmmin");
      continue;
    }

    if (!Object.prototype.hasOwnProperty.call(pSettings, key)) continue;
    if (valuesEqual(pSettings[key], cSettings[key])) continue;
    pushSettingChange(key);
  }

  // Mappings
  const pMappings = preset?.mappings || {};
  const cMappings = currentConfig?.mappings || createFactoryConfig().mappings;
  for (const inp of ALL_MAPPING_INPUTS) {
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
 * Serialize a preset or full config as a pasteable HaliKey Pro /dump script.
 */
export function serializeDumpScript(preset, { includeSave = false, includeHeader = false } = {}) {
  const lines = [];
  if (includeHeader && preset?.name) {
    lines.push(`# HaliKey Pro preset: ${preset.name}`);
  }
  const s = preset?.settings || {};
  const hasWpm = Object.prototype.hasOwnProperty.call(s, "wpm");
  const hasWordWpm = Object.prototype.hasOwnProperty.call(s, "wordWpm");
  const hasMin = Object.prototype.hasOwnProperty.call(s, "wpmmin");
  const hasMax = Object.prototype.hasOwnProperty.call(s, "wpmmax");
  const maxFirst = hasMin && hasMax && s.wpmmax > SETTING_MAP.wpmmax.default;

  const emitted = new Set();
  for (const def of SETTING_DEFS) {
    const k = def.key;
    if (emitted.has(k)) continue;
    if (k === "wpm" || k === "wordWpm") {
      if (hasWpm || hasWordWpm) {
        const charWpm = hasWpm ? s.wpm : SETTING_MAP.wpm.default;
        const wordWpm = hasWordWpm ? s.wordWpm : null;
        lines.push(
          wordWpm !== null && wordWpm !== undefined && wordWpm !== charWpm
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

  for (const inp of ALL_MAPPING_INPUTS) {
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
 * Parse /dump output (or a hand-written list of HaliKey Pro slash commands)
 * into a preset object, plus any unrecognized lines / parsed device ID.
 */
export function parseDumpText(text, { name = "Imported /dump", description = "Imported from HaliKey Pro /dump output." } = {}) {
  const settings = {};
  const mappings = {};
  const messages = {};
  const warnings = [];
  let deviceId = null;
  let recognizedCount = 0;

  const lines = String(text ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    // Strip common serial prompt prefixes like "> " if pasted from a terminal.
    line = line.replace(/^[>$]\s*/, "");
    if (!line.startsWith("/")) continue;

    const firstSpace = line.search(/\s/);
    const cmd = (firstSpace === -1 ? line : line.slice(0, firstSpace)).toLowerCase();
    const rest = firstSpace === -1 ? "" : line.slice(firstSpace).trim();
    const args = rest ? rest.split(/\s+/) : [];

    const warn = (msg) => warnings.push(`Line ${i + 1}: ${msg}`);

    switch (cmd) {
      case "/mode": {
        const val = (args[0] || "").toLowerCase();
        const res = validateSettingValue("mode", val);
        if (res.ok) { settings.mode = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/wpm": {
        const c = Number(args[0]);
        const resC = validateSettingValue("wpm", c);
        if (!resC.ok) { warn(resC.error); break; }
        settings.wpm = resC.value;
        if (args.length >= 2) {
          const w = Number(args[1]);
          const resW = validateSettingValue("wordWpm", w);
          if (!resW.ok) warn(resW.error);
          else settings.wordWpm = resW.value === resC.value ? null : resW.value;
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
        const res = validateSettingValue(key, Number(args[0]));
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
        });
        if (res.ok) { settings.weights = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/volmode": {
        const res = validateSettingValue("volmode", (args[0] || "").toLowerCase());
        if (res.ok) { settings.volmode = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/debounce": {
        const tok = (args[0] || "").toLowerCase();
        const val = tok === "auto" ? "auto" : Number(tok);
        const res = validateSettingValue("debounce", val);
        if (res.ok) { settings.debounce = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/swap":
      case "/amemory":
      case "/interrupt":
      case "/swmsg":
      case "/sidetone":
      case "/pttkey":
      case "/breakin":
      case "/led":
      case "/timing": {
        const key = cmd.slice(1);
        const b = parseBoolToken(args[0]);
        if (b === null) warn(`Expected on/off value for ${cmd}.`);
        else { settings[key] = b; recognizedCount++; }
        break;
      }
      case "/map": {
        if (args.length === 1 && args[0].toLowerCase() === "defaults") {
          for (const inp of ALL_MAPPING_INPUTS) mappings[inp.id] = inp.defaultAction;
          recognizedCount++;
          break;
        }
        if (args.length < 2) { warn("Expected input and action for /map."); break; }
        // Accept accidental plural alias "paddles-sleeve" -> "paddle-sleeve" gracefully.
        const rawInput = args[0].toLowerCase().replace(/^paddles-/, "paddle-");
        const act = args[1].toLowerCase();
        const res = validateMapping(rawInput, act);
        if (res.ok) { mappings[rawInput] = res.value; recognizedCount++; }
        else warn(res.error);
        break;
      }
      case "/msg": {
        const slot = args[0];
        if (!MESSAGE_SLOTS.includes(slot)) { warn(`Invalid /msg slot "${slot}".`); break; }
        const idx = rest.indexOf(slot);
        let body = rest.slice(idx + slot.length).trim();
        if (body === '""' || body === "''") body = "";
        else if (body.length >= 2 && ((body.startsWith('"') && body.endsWith('"')) || (body.startsWith("'") && body.endsWith("'")))) {
          body = body.slice(1, -1);
        }
        messages[slot] = body;
        recognizedCount++;
        break;
      }
      case "/id": {
        if (args[0]) deviceId = args[0].toUpperCase();
        break;
      }
      case "/save":
      case "/dump":
      case "/show":
      case "/help":
        // Ignored control commands inside pasted scripts
        break;
      default:
        warn(`Unrecognized command "${cmd}".`);
    }
  }

  return {
    preset: {
      schema: PRESET_SCHEMA,
      name,
      description,
      settings,
      mappings,
      messages,
    },
    deviceId,
    recognizedCount,
    warnings,
  };
}

/**
 * Best-effort parser for /show output to extract device identity, versions,
 * and disabled-at-boot inputs.
 */
export function parseShowText(text) {
  const raw = String(text ?? "");
  const info = {
    raw,
    firmware: null,
    hardware: null,
    deviceId: null,
    built: null,
    hash: null,
    disabledInputs: [],
  };

  // Matches both "HaliKey Pro firmware 2026-12-17.0" (real first line) and "Firmware: ..."
  const headerFwMatch = raw.match(/HaliKey\s+(?:Pro|MIDI)\s+firmware\s+([^\r\n]+)/i);
  const fwMatch = raw.match(/(?:firmware|fw)\s*(?:version)?\s*[:=]\s*([^\r\n]+)/i);
  if (headerFwMatch) info.firmware = headerFwMatch[1].trim();
  else if (fwMatch) info.firmware = fwMatch[1].trim();

  const hwMatch = raw.match(/(?:hardware|hw|board)\s*(?:version|rev)?\s*[:=]\s*([^\r\n]+)/i);
  if (hwMatch) info.hardware = hwMatch[1].trim();

  const idMatch = raw.match(/(?:device\s*id|id)\s*[:=]\s*([A-Za-z0-9]{4})/i);
  if (idMatch) info.deviceId = idMatch[1].toUpperCase();

  const builtMatch = raw.match(/Built\s*:\s*([^\r\n]+?)(?:\s+Hash\s*:\s*([A-Fa-f0-9]+))?$/im);
  if (builtMatch) {
    info.built = builtMatch[1].trim();
    if (builtMatch[2]) info.hash = builtMatch[2].trim();
  }

  const disabledMatch = raw.match(/inputs?\s+disabled\s*:\s*([^\r\n]+)/i);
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
