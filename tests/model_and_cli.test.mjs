import test from "node:test";
import assert from "node:assert/strict";

import {
  PRESET_SCHEMA,
  collectConfigWarnings,
  createEmptyPreset,
  createFactoryConfig,
  resolveEffectiveConfig,
  validatePreset,
} from "../src/model.js";
import {
  computeDiff,
  parseDumpText,
  parseShowText,
  serializeDumpScript,
} from "../src/cli_protocol.js";
import { BUILTIN_PRESETS } from "../src/presets_builtin.js";
import { buildMessageTimeline, computeMorseTiming, encodeMorseDisplay, tokenizeMessage } from "../src/sim/morse.js";

test("all built-in presets pass validation", () => {
  for (const preset of BUILTIN_PRESETS) {
    const res = validatePreset(preset, createFactoryConfig());
    assert.equal(res.ok, true, `${preset.id} failed: ${res.errors.join("; ")}`);
  }
});

test("validatePreset rejects invalid wpmmin >= wpmmax and Farnsworth > char speed", () => {
  const badRange = {
    schema: PRESET_SCHEMA,
    name: "Bad Range",
    settings: { wpmmin: 30, wpmmax: 25 },
  };
  const res1 = validatePreset(badRange);
  assert.equal(res1.ok, false);
  assert.match(res1.errors[0], /Speed knob slowest/);

  const badFarn = {
    schema: PRESET_SCHEMA,
    name: "Bad Farnsworth",
    settings: { wpm: 15, wordWpm: 20 },
  };
  const res2 = validatePreset(badFarn);
  assert.equal(res2.ok, false);
  assert.match(res2.errors[0], /Farnsworth/);
});

test("computeDiff only emits changed included items and orders wpmmax before wpmmin when raising range", () => {
  const current = createFactoryConfig(); // wpmmin=10, wpmmax=35
  const preset = createEmptyPreset("High Speed");
  preset.settings.wpmmin = 40;
  preset.settings.wpmmax = 55;
  preset.settings.mode = "a";
  preset.mappings["paddle-sleeve"] = "ptt";
  preset.messages["1"] = "cq test de n1rwj";

  const { changes, commands } = computeDiff(preset, current);
  assert.equal(changes.length, 5);
  assert.equal(commands[0], "/mode a");
  // wpmmax MUST precede wpmmin so 40 isn't rejected against old max 35
  const idxMax = commands.indexOf("/wpmmax 55");
  const idxMin = commands.indexOf("/wpmmin 40");
  assert.ok(idxMax !== -1 && idxMin !== -1 && idxMax < idxMin, `Expected /wpmmax before /wpmmin: ${commands.join(", ")}`);
  assert.ok(commands.includes("/map paddle-sleeve ptt"));
  assert.ok(commands.includes("/msg 1 cq test de n1rwj"));
});

test("parseDumpText round-trips serializeDumpScript cleanly and accepts plural paddles-sleeve alias", () => {
  const full = createFactoryConfig();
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

  const script = serializeDumpScript(full, { includeSave: true });
  const parsed = parseDumpText(script + "\n/map paddles-sleeve ptt\n");
  assert.equal(parsed.warnings.length, 0);
  const resolved = resolveEffectiveConfig(parsed.preset, createFactoryConfig());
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
});

test("parseShowText extracts firmware, hardware, device ID, and disabled inputs", () => {
  const sample = [
    "HaliKey Pro firmware 2026-12-17.0",
    "Hardware: v3.0",
    "Device ID: 7K3Q",
    "Inputs disabled: paddle-sleeve, ptt-ring",
  ].join("\n");
  const info = parseShowText(sample);
  assert.equal(info.deviceId, "7K3Q");
  assert.equal(info.hardware, "v3.0");
  assert.equal(info.firmware, "2026-12-17.0");
  assert.deepEqual(info.disabledInputs, ["paddle-sleeve", "ptt-ring"]);

  const legacySample = "HaliKey MIDI firmware 2026-12-17.0\nHardware: v2.1";
  const legacyInfo = parseShowText(legacySample);
  assert.equal(legacyInfo.firmware, "2026-12-17.0");
  assert.equal(legacyInfo.hardware, "v2.1");
});

test("collectConfigWarnings flags TRS sleeve short hazard and Software Keyer sidetone", () => {
  const cfg = createFactoryConfig();
  cfg.mappings["paddle-sleeve"] = "ptt";
  cfg.settings.mode = "sw";
  cfg.settings.sidetone = true;
  const warnings = collectConfigWarnings(cfg);
  assert.ok(warnings.some((w) => w.id === "paddle-sleeve-trs"));
  assert.ok(warnings.some((w) => w.id === "sw-sidetone"));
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
