import test from "node:test";
import assert from "node:assert/strict";

import {
  ALL_DEVICE_IDS,
  DEVICE_IDS,
  LEGACY_PRESET_SCHEMA,
  MESSAGE_MAX_LENGTH,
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
  validateSettingValue,
} from "../src/lib/model.ts";
import {
  computeDiff,
  parseDumpText,
  parseShowText,
  parseStatusText,
  serializeDumpScript,
} from "../src/lib/cli_protocol.ts";
import midiFixture from "./fixtures/midi-2026-12-21.0.json" with { type: "json" };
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

  // Real physical HaliKey MIDI v2.0 (2026-12-21.0) golden bench fixture
  const realParsedDump = parseDumpText(midiFixture.dump, { deviceId: "midi" });
  assert.deepEqual(realParsedDump.warnings, []);
  assert.equal(realParsedDump.preset.settings.debug, false);
  assert.equal(realParsedDump.preset.settings.timing, true);
  assert.equal(realParsedDump.preset.settings.ptttip, true);
  assert.equal(realParsedDump.preset.settings.wordWpm, null);
  assert.equal(realParsedDump.preset.settings.ledbrightness, 100);

  const realParsedShow = parseShowText(midiFixture.show, { dumpParsed: realParsedDump });
  assert.equal(realParsedShow.deviceModel, "midi");
  assert.equal(realParsedShow.firmware, "2026-12-21.0");
  assert.equal(realParsedShow.deviceId, "YK9P");
  assert.equal(realParsedShow.legacyFirmware, false);

  const realStatus = parseStatusText(midiFixture.status);
  assert.ok(realStatus);
  assert.equal(realStatus.product, "midi");
  assert.equal(realStatus.hardware, "v2.0");
  assert.equal(realStatus.firmware, "2026-12-21.0");
  assert.equal(realStatus.deviceId, "YK9P");
  assert.equal(realStatus.usbPid, 0x10cc);
  assert.deepEqual(realStatus.inputs, ["paddle-tip", "paddle-ring"]);
  assert.deepEqual(realStatus.inputsDisabled, []);
  assert.equal(realStatus.settingsDirty, false);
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

test("regression: MIDI /dump with /map defaults infers midi without Pro inputs, and URL/parser/validation guards hold", () => {
  // Real MIDI /dump parsed WITHOUT deviceId must infer midi and never populate Pro-only inputs
  const inferredMidi = parseDumpText(midiFixture.dump);
  assert.equal(inferredMidi.inferredDevice, "midi");
  assert.equal(inferredMidi.inferredConfidence, "explicit");
  assert.equal(inferredMidi.preset.device, "midi");
  assert.equal(inferredMidi.preset.mappings["button-1"], undefined);
  assert.equal(inferredMidi.preset.mappings["paddle-tip"], "left-paddle");
  assert.equal(inferredMidi.preset.mappings["paddle-ring"], "right-paddle");

  // URL param hardening: reject untrusted releaseBaseUrl hosts & XSS release payloads, allow Halibut & localhost
  const evilParams = resolveUrlParams(
    "?release=%3Cimg%20src=x%20onerror=alert(1)%3E&releaseBaseUrl=https://evil.example/releases",
  );
  assert.equal(evilParams.release, null);
  assert.equal(evilParams.releaseBaseUrl, null);

  const trustedParams = resolveUrlParams(
    "?release=2026-12-21.0&releaseBaseUrl=https://halibut-electronics.github.io/HaliKey-Releases/releases/",
  );
  assert.equal(trustedParams.release, "2026-12-21.0");
  assert.equal(trustedParams.releaseBaseUrl, "https://halibut-electronics.github.io/HaliKey-Releases/releases");

  // Strict numeric validation rejects booleans, null, arrays, and empty strings
  assert.equal(validateSettingValue("wpm", true).ok, false);
  assert.equal(validateSettingValue("wpm", "").ok, false);
  assert.equal(validateSettingValue("wpm", null).ok, false);
  assert.equal(validateSettingValue("debounce", "").ok, false);

  // MESSAGE_MAX_LENGTH (111) enforcement in validatePreset
  const okPreset = createEmptyPreset("Max msg", "", "midi");
  okPreset.messages["1"] = "A".repeat(MESSAGE_MAX_LENGTH);
  assert.equal(validatePreset(okPreset).ok, true);
  const tooLong = createEmptyPreset("Too long", "", "midi");
  tooLong.messages["1"] = "A".repeat(MESSAGE_MAX_LENGTH + 1);
  assert.equal(validatePreset(tooLong).ok, false);

  // Farnsworth wordWpm === wpm produces zero diff and lowering wpm never emits invalid /wpm <low> <high>
  const devCfg = createFactoryConfig("pro");
  devCfg.settings.wpm = 20;
  devCfg.settings.wordWpm = null;
  const sameWordPreset = createEmptyPreset("Equal wordWpm", "", "pro");
  sameWordPreset.settings.wpm = 20;
  sameWordPreset.settings.wordWpm = 20;
  assert.equal(computeDiff(sameWordPreset, devCfg).commands.length, 0);

  const farnDev = createFactoryConfig("pro");
  farnDev.settings.wpm = 25;
  farnDev.settings.wordWpm = 18;
  const lowerCharOnly = createEmptyPreset("Lower char", "", "pro");
  lowerCharOnly.settings.wpm = 15;
  const lowerDiff = computeDiff(lowerCharOnly, farnDev);
  assert.deepEqual(lowerDiff.commands, ["/wpm 15"]);

  // Bare /debounce and bare /msg 1 warn instead of mutating silently; embedded quotes in /msg stay intact
  const edgeDump = parseDumpText('/debounce\n/msg 1\n/msg 2 cq "test" de n1rwj\n', { deviceId: "midi" });
  assert.ok(edgeDump.warnings.some((w) => /debounce/i.test(w)));
  assert.ok(edgeDump.warnings.some((w) => /msg/i.test(w)));
  assert.equal(edgeDump.preset.messages["2"], 'cq "test" de n1rwj');

  // /show message lines containing keywords must not pollute device/firmware detection
  const trickyShow = parseShowText(
    [
      "HaliKey MIDI firmware 2026-12-21.0",
      "Hardware: v2.0",
      "  1: HaliKey Pro USB name: FAKE",
      "  2: Serial number: BADD",
      "USB name: HaliKey MIDI-YK9P   Serial number: YK9P",
    ].join("\n"),
  );
  assert.equal(trickyShow.deviceModel, "midi");
  assert.equal(trickyShow.deviceId, "YK9P");
});
