import test from "node:test";
import assert from "node:assert/strict";

import {
  ALL_DEVICE_IDS,
  DEVICE_IDS,
  LEGACY_PRESET_SCHEMA,
  PRESET_SCHEMA,
  collectConfigWarnings,
  createEmptyPreset,
  createFactoryConfig,
  filterPresetForDevice,
  getDeviceProfile,
  getDeviceSettingDefs,
  inferDeviceFromMidiName,
  parseDeviceQueryParam,
  resolveEffectiveConfig,
  resolveUrlParams,
  validatePreset,
} from "../src/lib/model.ts";
import {
  computeDiff,
  parseDumpText,
  parseShowText,
  serializeDumpScript,
} from "../src/lib/cli_protocol.ts";
import { BUILTIN_PRESETS, getBuiltinPresetsForDevice } from "../src/lib/presets_builtin.ts";
import { buildMessageTimeline, computeMorseTiming, encodeMorseDisplay, tokenizeMessage } from "../src/lib/sim/morse.ts";

test("all built-in presets across Pro, MIDI+, and MIDI pass validation", () => {
  for (const devId of DEVICE_IDS) {
    const presets = getBuiltinPresetsForDevice(devId);
    assert.ok(presets.length >= 3, `Expected at least 3 presets for ${devId}`);
  }
  for (const preset of BUILTIN_PRESETS) {
    const dev = preset.device || "pro";
    const res = validatePreset(preset, createFactoryConfig(dev));
    assert.equal(res.ok, true, `${preset.id} (${dev}) failed: ${res.errors.join("; ")}`);
  }
});

test("legacy halikey-pro-preset-v1 presets remain backward-compatible and MIDI rejects Pro-only keys", () => {
  const legacyPro = {
    schema: LEGACY_PRESET_SCHEMA,
    name: "Old Pro Preset",
    settings: { mode: "a", tone: 650 },
  };
  const okRes = validatePreset(legacyPro);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.preset.schema, PRESET_SCHEMA);
  assert.equal(okRes.preset.device, "pro");

  const badMidi = {
    schema: PRESET_SCHEMA,
    device: "midi",
    name: "Bad MIDI",
    settings: { tone: 700 },
  };
  const failRes = validatePreset(badMidi);
  assert.equal(failRes.ok, false);
  assert.match(failRes.errors[0], /not supported on HaliKey MIDI/);
});

test("MIDI/MIDI+ device profiles expose accurate defaults, labels, and /ptttip scoping", () => {
  const proCfg = createFactoryConfig("pro");
  const midiPlusCfg = createFactoryConfig("midi-plus");
  const midiCfg = createFactoryConfig("midi");

  assert.equal(proCfg.settings.ledbrightness, 50);
  assert.equal(midiPlusCfg.settings.ledbrightness, 100);
  assert.equal(midiCfg.settings.ledbrightness, 100);
  assert.equal(midiCfg.settings.ptttip, true);
  assert.equal("ptttip" in midiPlusCfg.settings, false);
  assert.equal("ptttip" in proCfg.settings, false);

  const midiDefs = getDeviceSettingDefs("midi");
  assert.equal(midiDefs.find((d) => d.key === "wpm")?.label, "Speed for Messages");
  assert.equal(midiDefs.find((d) => d.key === "pttkey")?.label, "PTT with Messages");
});

test("validatePreset rejects invalid wpmmin >= wpmmax and Farnsworth > char speed", () => {
  const badRange = {
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Bad Range",
    settings: { wpmmin: 30, wpmmax: 25 },
  };
  const res1 = validatePreset(badRange);
  assert.equal(res1.ok, false);
  assert.match(res1.errors[0], /Speed knob slowest/);

  const badFarn = {
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Bad Farnsworth",
    settings: { wpm: 15, wordWpm: 20 },
  };
  const res2 = validatePreset(badFarn);
  assert.equal(res2.ok, false);
  assert.match(res2.errors[0], /Farnsworth/);
});

test("computeDiff only emits changed included items and orders wpmmax before wpmmin when raising range", () => {
  const current = createFactoryConfig("pro");
  const preset = createEmptyPreset("High Speed", "", "pro");
  preset.settings.wpmmin = 40;
  preset.settings.wpmmax = 55;
  preset.settings.mode = "a";
  preset.mappings["paddle-sleeve"] = "ptt";
  preset.messages["1"] = "cq test de n1rwj";

  const { changes, commands } = computeDiff(preset, current);
  assert.equal(changes.length, 5);
  assert.equal(commands[0], "/mode a");
  const idxMax = commands.indexOf("/wpmmax 55");
  const idxMin = commands.indexOf("/wpmmin 40");
  assert.ok(idxMax !== -1 && idxMin !== -1 && idxMax < idxMin, `Expected /wpmmax before /wpmmin: ${commands.join(", ")}`);
  assert.ok(commands.includes("/map paddle-sleeve ptt"));
  assert.ok(commands.includes("/msg 1 cq test de n1rwj"));
});

test("computeDiff handles MIDI /ptttip and filters unsupported Pro keys cleanly", () => {
  const midiCurrent = createFactoryConfig("midi");
  const midiPreset = createEmptyPreset("MIDI CW", "", "midi");
  midiPreset.settings.ptttip = false;
  midiPreset.settings.wpm = 24;
  midiPreset.mappings["paddle-tip"] = "straight-key";

  const { changes, commands } = computeDiff(midiPreset, midiCurrent);
  assert.equal(changes.length, 3);
  assert.ok(commands.includes("/ptttip off"));
  assert.ok(commands.includes("/wpm 24"));
  assert.ok(commands.includes("/map paddle-tip straight-key"));

  const proPreset = createEmptyPreset("Cross", "", "pro");
  proPreset.settings.mode = "a";
  proPreset.settings.wpm = 26;
  proPreset.mappings["button-1"] = "ptt";
  proPreset.mappings["paddle-tip"] = "straight-key";
  const filtered = filterPresetForDevice(proPreset, "midi");
  assert.deepEqual(filtered.settings, { wpm: 26 });
  assert.deepEqual(filtered.mappings, { "paddle-tip": "straight-key" });
});

test("parseDumpText round-trips serializeDumpScript cleanly for Pro and MIDI", () => {
  const full = createFactoryConfig("pro");
  full.settings.mode = "a";
  full.settings.wpm = 24;
  full.settings.wordWpm = 14;
  full.settings.weights = { dah: 3.2, charSpace: 3.5, wordSpace: 7.5 };
  full.settings.debounce = 8;
  full.settings.volmode = "all";
  full.mappings["paddle-sleeve"] = "ptt";
  full.mappings["ptt-ring"] = "msg1";
  full.messages["1"] = "cq fd de n6mts <sk>";
  full.messages["2"] = "";

  const script = serializeDumpScript(full, { includeSave: true, deviceId: "pro" });
  const parsed = parseDumpText(script + "\n/map paddles-sleeve ptt\n");
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.inferredDevice, "pro");
  assert.equal(parsed.inferredConfidence, "explicit");
  const resolved = resolveEffectiveConfig(parsed.preset, createFactoryConfig("pro"));
  assert.equal(resolved.settings.mode, "a");
  assert.equal(resolved.settings.wpm, 24);
  assert.equal(resolved.settings.wordWpm, 14);
  assert.deepEqual(resolved.settings.weights, { dah: 3.2, charSpace: 3.5, wordSpace: 7.5 });
  assert.equal(resolved.settings.debounce, 8);
  assert.equal(resolved.settings.volmode, "all");
  assert.equal(resolved.mappings["paddle-sleeve"], "ptt");
  assert.equal(resolved.mappings["ptt-ring"], "msg1");
  assert.equal(resolved.messages["1"], "cq fd de n6mts <sk>");
  assert.equal(resolved.messages["2"], "");

  const midiDump = parseDumpText("/wpm 22\n/ptttip off\n/map paddle-tip straight-key\n/msg 1 cq de n6mts k\n");
  assert.equal(midiDump.warnings.length, 0);
  assert.equal(midiDump.inferredDevice, "midi");
  assert.equal(midiDump.inferredConfidence, "explicit");
  assert.equal(midiDump.preset.settings.ptttip, false);

  const midiPlusDump = parseDumpText("/wpm 22\n/map paddle-sleeve ptt\n");
  assert.equal(midiPlusDump.warnings.length, 0);
  assert.equal(midiPlusDump.inferredDevice, "midi-plus");
  assert.equal(midiPlusDump.inferredConfidence, "explicit");

  const ambiguousDump = parseDumpText("/wpm 24\n/msg 1 cq test\n");
  assert.equal(ambiguousDump.warnings.length, 0);
  assert.equal(ambiguousDump.inferredDevice, null);
  assert.equal(ambiguousDump.inferredConfidence, "ambiguous");
  assert.equal(ambiguousDump.preset.settings.wpm, 24);
  assert.equal(ambiguousDump.preset.messages["1"], "cq test");

  // Round-trip # Name / # Device / # Description comment metadata in /dump files
  const headered = serializeDumpScript(
    {
      name: "Field Day MIDI+",
      device: "midi-plus",
      description: "24 WPM with CQ FD on Msg 1",
      settings: { wpm: 24 },
      mappings: {},
      messages: { "1": "cq fd de n1rwj k" },
    },
    { includeHeader: true, includeSave: false, deviceId: "midi-plus" },
  );
  assert.match(headered, /^# Name: Field Day MIDI\+/m);
  assert.match(headered, /^# Device: midi-plus$/m);
  assert.match(headered, /^# Description: 24 WPM with CQ FD on Msg 1$/m);
  const parsedHeadered = parseDumpText(headered);
  assert.equal(parsedHeadered.inferredDevice, "midi-plus");
  assert.equal(parsedHeadered.inferredConfidence, "explicit");
  assert.equal(parsedHeadered.preset.name, "Field Day MIDI+");
  assert.equal(parsedHeadered.preset.description, "24 WPM with CQ FD on Msg 1");
});

test("parseShowText detects Pro, MIDI+, MIDI, and pre-rewrite legacy MIDI firmware", () => {
  const proSample = [
    "HaliKey Pro firmware 2026-12-17.0",
    "Hardware: v3.0",
    "Device ID: 7K3Q",
    "Inputs disabled: paddle-sleeve, ptt-ring",
  ].join("\n");
  const proInfo = parseShowText(proSample);
  assert.equal(proInfo.deviceModel, "pro");
  assert.equal(proInfo.deviceId, "7K3Q");
  assert.equal(proInfo.hardware, "v3.0");
  assert.equal(proInfo.firmware, "2026-12-17.0");
  assert.equal(proInfo.legacyFirmware, false);
  assert.deepEqual(proInfo.disabledInputs, ["paddle-sleeve", "ptt-ring"]);

  const midiPlusDump = parseDumpText("/wpm 20\n/map paddle-tip left-paddle\n/map paddle-ring right-paddle\n/map paddle-sleeve ptt\n");
  const midiPlusInfo = parseShowText("HaliKey MIDI firmware 2026-12-17.0\nHardware: v2.2", { dumpParsed: midiPlusDump });
  assert.equal(midiPlusInfo.deviceModel, "midi-plus");
  assert.equal(midiPlusInfo.firmware, "2026-12-17.0");

  const midiDump = parseDumpText("/wpm 20\n/ptttip on\n/map paddle-tip left-paddle\n/map paddle-ring right-paddle\n");
  const midiInfo = parseShowText("HaliKey MIDI firmware 2026-12-17.0\nHardware: v2.1", { dumpParsed: midiDump });
  assert.equal(midiInfo.deviceModel, "midi");

  const legacySample = [
    "Built: Jun 23 2026 14:31:22  Hash: 4841597",
    "LEDs: ON",
    "MIDI: ON",
    "Timing: OFF",
    "PTT: ON",
  ].join("\n");
  const legacyInfo = parseShowText(legacySample);
  assert.equal(legacyInfo.legacyFirmware, true);
  assert.equal(legacyInfo.deviceModel, "midi");
  assert.equal(legacyInfo.legacySettings.led, true);
  assert.equal(legacyInfo.legacySettings.timing, false);
  assert.equal(legacyInfo.legacySettings.ptttip, true);

  // Real physical HaliKey MIDI v2.0 (2026-12-21.0) bench capture
  const realMidiShow = [
    "HaliKey MIDI firmware 2026-12-21.0",
    "Hardware: v2.0 (A3 floating, no ID divider)",
    "  A3 floating test: 0.954 with pull-up, 0.016 with pull-down (of Vcc)",
    "Mode: Software Keyer   Paddles: normal",
    "Messages (MoMIDI Straight Key: the computer makes the side-tone): interrupt on",
    "  Speed: 20 wpm, word 20.0 wpm   Weights: 3.00 3.00 7.00",
    "PTT on Tip: on",
    "Debug: off   Timing: on   LED: on, 100%",
    "USB name: HaliKey MIDI-YK9P   Serial number: YK9P",
  ].join("\n");
  const realMidiDump = [
    "/wpm 20 20",
    "/weights 3 3 7",
    "/swap off",
    "/map defaults",
    "/map paddle-tip left-paddle",
    "/map paddle-ring right-paddle",
    '/msg 1 ""',
    '/msg 2 ""',
    '/msg 3 ""',
    '/msg 4 ""',
    "/interrupt on",
    "/ptttip on",
    "/pttkey off",
    "/pttlead 0",
    "/ptthang 250",
    "/breakin off",
    "/debounce auto",
    "/timing on",
    "/led on",
    "/ledbrightness 100",
    "/debug off",
    "/save",
  ].join("\n");
  const realParsedDump = parseDumpText(realMidiDump, { deviceId: "midi" });
  assert.deepEqual(realParsedDump.warnings, []);
  assert.equal(realParsedDump.preset.settings.debug, false);
  assert.equal(realParsedDump.preset.settings.timing, true);
  assert.equal(realParsedDump.preset.settings.ptttip, true);
  assert.equal(realParsedDump.preset.settings.wordWpm, null);
  assert.equal(realParsedDump.preset.settings.ledbrightness, 100);

  const realParsedShow = parseShowText(realMidiShow, { dumpParsed: realParsedDump });
  assert.equal(realParsedShow.deviceModel, "midi");
  assert.equal(realParsedShow.firmware, "2026-12-21.0");
  assert.equal(realParsedShow.deviceId, "YK9P");
  assert.equal(realParsedShow.legacyFirmware, false);
});

test("collectConfigWarnings flags TRS sleeve short hazard, /ptttip note, and Software Keyer sidetone", () => {
  const cfg = createFactoryConfig("pro");
  cfg.mappings["paddle-sleeve"] = "ptt";
  cfg.settings.mode = "sw";
  cfg.settings.sidetone = true;
  const warnings = collectConfigWarnings(cfg);
  assert.ok(warnings.some((w) => w.id === "paddle-sleeve-trs"));
  assert.ok(warnings.some((w) => w.id === "sw-sidetone"));

  const midiCfg = createFactoryConfig("midi");
  const midiWarnings = collectConfigWarnings(midiCfg);
  assert.ok(midiWarnings.some((w) => w.id === "midi-ptttip-active"));
});

test("morse tokenizer handles <prosign> run-togethers and Farnsworth timing", () => {
  const tokens = tokenizeMessage("cq <sk> <hh>");
  assert.equal(tokens.length, 6);
  assert.equal(tokens[3].kind, "prosign");
  assert.equal(tokens[3].pattern, "...-.-");
  assert.equal(tokens[5].pattern, "........");

  const standard = computeMorseTiming({ wpm: 20, wordWpm: null, weights: { dah: 3, charSpace: 3, wordSpace: 7 } });
  assert.equal(standard.ditMs, 60);
  assert.equal(standard.dahMs, 180);
  assert.equal(standard.charSpaceMs, 180);
  assert.equal(standard.wordSpaceMs, 420);

  const farn = computeMorseTiming({ wpm: 20, wordWpm: 10, weights: { dah: 3, charSpace: 3, wordSpace: 7 } });
  assert.equal(farn.ditMs, 60);
  assert.ok(farn.charSpaceMs > standard.charSpaceMs);
  assert.ok(farn.wordSpaceMs > standard.wordSpaceMs);

  assert.match(encodeMorseDisplay("e t"), /·\s+\/\s+−/);
  assert.ok(buildMessageTimeline("cq", { wpm: 20 }).length > 0);
});

test("parseDeviceQueryParam and resolveUrlParams support direct links for pro, midi-plus, midi, and serial", () => {
  assert.deepEqual(ALL_DEVICE_IDS, ["pro", "midi-plus", "midi", "serial"]);
  assert.equal(getDeviceProfile("serial").hasFirmware, false);

  assert.equal(parseDeviceQueryParam("pro"), "pro");
  assert.equal(parseDeviceQueryParam("HaliKey-Pro"), "pro");
  assert.equal(parseDeviceQueryParam("midi-plus"), "midi-plus");
  assert.equal(parseDeviceQueryParam("midi+"), "midi-plus");
  assert.equal(parseDeviceQueryParam("MIDIPlus"), "midi-plus");
  assert.equal(parseDeviceQueryParam("midi"), "midi");
  assert.equal(parseDeviceQueryParam("serial"), "serial");
  assert.equal(parseDeviceQueryParam("v1"), "serial");
  assert.equal(parseDeviceQueryParam("unknown"), null);

  assert.equal(inferDeviceFromMidiName("HaliKey Pro"), "pro");
  assert.equal(inferDeviceFromMidiName("HaliKey Pro v3.0"), "pro");
  assert.equal(inferDeviceFromMidiName("HaliKey MIDI+"), "midi-plus");
  assert.equal(inferDeviceFromMidiName("HaliKey MIDI Plus"), "midi-plus");
  assert.equal(inferDeviceFromMidiName("HaliKey MIDI"), "midi");
  assert.equal(inferDeviceFromMidiName("Generic USB MIDI Keyboard"), null);

  assert.deepEqual(resolveUrlParams("?device=serial"), {
    device: "serial",
    hasExplicitDevice: true,
    view: null,
    release: null,
    action: null,
    releaseBaseUrl: null,
  });
  assert.deepEqual(resolveUrlParams("?device=midi-plus&view=simulator&release=2026-12-17.0&action=flash&releaseBaseUrl=http://127.0.0.1:8000/releases/"), {
    device: "midi-plus",
    hasExplicitDevice: true,
    view: "simulator",
    release: "2026-12-17.0",
    action: "flash",
    releaseBaseUrl: "http://127.0.0.1:8000/releases",
  });
  assert.deepEqual(resolveUrlParams("?model=midi&releaseBaseUrl=javascript:alert(1)"), {
    device: "midi",
    hasExplicitDevice: true,
    view: null,
    release: null,
    action: null,
    releaseBaseUrl: null,
  });
  assert.deepEqual(resolveUrlParams(""), {
    device: "pro",
    hasExplicitDevice: false,
    view: null,
    release: null,
    action: null,
    releaseBaseUrl: null,
  });
});
