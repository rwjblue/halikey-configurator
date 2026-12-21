import test from "node:test";
import assert from "node:assert/strict";

import { VirtualHaliKeyPro } from "../src/sim/virtual_device.js";

test("VirtualHaliKeyPro executes CLI commands, auto-saves after 15s, and pulses purple LED", () => {
  const dev = new VirtualHaliKeyPro({ now: 0, deviceId: "7K3Q" });
  assert.equal(dev.dirty, false);

  const resp = dev.execCommand("/mode a", 1000);
  assert.match(resp, /Mode: a/);
  assert.equal(dev.config.settings.mode, "a");
  assert.equal(dev.dirty, true);

  // Boolean flip when value omitted (Section 10.3)
  dev.execCommand("/swap", 1000);
  assert.equal(dev.config.settings.swap, true);

  // Still unsaved at 15999ms
  dev.step(15999);
  assert.equal(dev.dirty, true);

  // Auto-saves at 16000ms (15s after 1000ms) -> purple Status LED pulse
  dev.step(16000);
  assert.equal(dev.dirty, false);
  assert.equal(dev.getLedState().status, "purple");
  assert.equal(dev.savedConfig.settings.mode, "a");
});

test("VirtualHaliKeyPro boot TRS short disables paddle-sleeve, while hot-plug TRS holds PTT down", () => {
  const dev = new VirtualHaliKeyPro({ now: 0 });
  dev.execCommand("/map paddle-sleeve ptt", 100);
  dev.execCommand("/save", 100);

  // Boot with TRS plug in Paddles socket -> paddle-sleeve disabled, PTT NOT stuck
  dev.plugs.paddles = "trs";
  dev.boot(200);
  assert.equal(dev.disabledInputs.has("paddle-sleeve"), true);
  assert.equal(dev.midiState.ptt, false);
  assert.ok(dev.consoleLog.some((e) => e.text.includes("This is expected if you are only using paddles")));

  // Boot with TRRS plug (not shorted), then hot-plug TRS after boot -> PTT sticks active!
  dev.plugs.paddles = "trrs";
  dev.boot(1000);
  assert.equal(dev.disabledInputs.has("paddle-sleeve"), false);
  assert.equal(dev.midiState.ptt, false);

  dev.setPlug("paddles", "trs");
  assert.equal(dev.midiState.ptt, true);
});

test("VirtualHaliKeyPro Iambic B sends Note 30 and sidetone, while Software Keyer sends Notes 20/21 without sidetone", () => {
  const dev = new VirtualHaliKeyPro({ now: 2000 });
  dev.plugs.paddles = "trrs";
  dev.boot(2000);

  // Iambic B: hold left paddle -> Note 30 ON + sidetone active
  dev.setInput("paddle-tip", true, 3000);
  assert.equal(dev.midiState.straight, true);
  assert.equal(dev.midiState.dit, false);
  assert.equal(dev.sidetoneActive, true);

  // Release after 10ms, element finishes at 3060ms (20 WPM = 60ms dit)
  dev.setInput("paddle-tip", false, 3010);
  dev.step(3065);
  assert.equal(dev.midiState.straight, false);
  assert.equal(dev.sidetoneActive, false);

  // Switch to Software Keyer mode -> Note 20 ON, Note 30 OFF, sidetone OFF
  dev.execCommand("/mode sw", 4000);
  dev.setInput("paddle-tip", true, 4010);
  assert.equal(dev.midiState.dit, true);
  assert.equal(dev.midiState.straight, false);
  assert.equal(dev.sidetoneActive, false);
  dev.setInput("paddle-tip", false, 4050);

  // /playmsg still generates local sidetone even in Software Keyer mode (Section 7.2)
  dev.execCommand("/msg 1 e", 4100);
  dev.execCommand("/playmsg 1", 4200);
  dev.step(4210);
  assert.equal(dev.sidetoneActive, true);
  assert.equal(dev.midiState.straight, false);
});

test("VirtualHaliKeyPro OLED menu Hold 1+4 navigation modifies settings and closes on timeout", () => {
  const dev = new VirtualHaliKeyPro({ now: 10000 });
  dev.setInput("button-1", true, 10000);
  dev.setInput("button-4", true, 10000);
  dev.step(11000);
  assert.equal(dev.menu.open, true);
  assert.equal(dev.getOledState().topLeft, "MENU");

  dev.setInput("button-1", false, 11050);
  dev.setInput("button-4", false, 11050);

  // Enter Keyer category -> Mode -> edit -> step up -> back
  dev.setInput("button-4", true, 11100); // enter Keyer
  dev.setInput("button-4", false, 11120);
  assert.equal(dev.menu.level, 1);

  dev.setInput("button-4", true, 11200); // edit Mode
  dev.setInput("button-4", false, 11220);
  assert.equal(dev.menu.level, 2);

  dev.setInput("button-3", true, 11300); // next mode (b -> a)
  dev.setInput("button-3", false, 11320);
  assert.equal(dev.config.settings.mode, "a");

  // Auto-closes after 30s default menutimeout
  dev.step(11320 + 30000);
  assert.equal(dev.menu.open, false);
});

test("VirtualHaliKeyPro volume mixing obeys usb vs all mode and Speed knob preserves Farnsworth ratio", () => {
  const dev = new VirtualHaliKeyPro({ now: 5000 });
  dev.setKnob("usb-knob", 0.5, 5010);
  dev.setKnob("morse-knob", 0.6, 5020);

  assert.deepEqual(dev.getAudioMixGains(), { rxGain: 0.5, sidetoneGain: 0.6 });
  dev.execCommand("/volmode all", 5030);
  const allMix = dev.getAudioMixGains();
  assert.equal(allMix.rxGain, 0.5);
  assert.ok(Math.abs(allMix.sidetoneGain - 0.3) < 1e-9);

  // Set Farnsworth 20/10 (0.5 ratio), move speed knob to 100% (35 WPM) -> wordWpm ~18
  dev.execCommand("/wpm 20 10", 5100);
  dev.setKnob("speed-knob", 1.0, 5110);
  assert.equal(dev.config.settings.wpm, 35);
  assert.equal(dev.config.settings.wordWpm, 18);
});
