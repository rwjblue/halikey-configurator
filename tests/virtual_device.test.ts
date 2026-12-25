import test from "node:test";
import assert from "node:assert/strict";

import { VirtualHaliKeyPro } from "../src/lib/sim/virtual_device.ts";

test("VirtualHaliKeyPro executes CLI commands, auto-saves after 15s, and pulses purple LED", () => {
  const dev = new VirtualHaliKeyPro({ now: 0, deviceId: "7K3Q" });
  assert.equal(dev.dirty, false);

  const resp = dev.execCommand("/mode a", 1000);
  assert.match(resp, /Mode: a/);
  assert.equal(dev.config.settings.mode, "a");
  assert.equal(dev.dirty, true);

  dev.execCommand("/swap", 1000);
  assert.equal(dev.config.settings.swap, true);

  dev.step(15999);
  assert.equal(dev.dirty, true);

  dev.step(16000);
  assert.equal(dev.dirty, false);
  assert.equal(dev.getLedState().status, "purple");
  assert.equal(dev.savedConfig.settings.mode, "a");
});

test("VirtualHaliKeyPro boot TRS short disables paddle-sleeve, while hot-plug TRS holds PTT down", () => {
  const dev = new VirtualHaliKeyPro({ now: 0 });
  dev.execCommand("/map paddle-sleeve ptt", 100);
  dev.execCommand("/save", 100);

  dev.plugs.paddles = "trs";
  dev.boot(200);
  assert.equal(dev.disabledInputs.has("paddle-sleeve"), true);
  assert.equal(dev.midiState.ptt, false);
  assert.ok(dev.consoleLog.some((e) => e.text.includes("This is expected if you are only using paddles")));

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

  dev.setInput("paddle-tip", true, 3000);
  assert.equal(dev.midiState.straight, true);
  assert.equal(dev.midiState.dit, false);
  assert.equal(dev.sidetoneActive, true);

  dev.setInput("paddle-tip", false, 3010);
  dev.step(3065);
  assert.equal(dev.midiState.straight, false);
  assert.equal(dev.sidetoneActive, false);

  dev.execCommand("/mode sw", 4000);
  dev.setInput("paddle-tip", true, 4010);
  assert.equal(dev.midiState.dit, true);
  assert.equal(dev.midiState.straight, false);
  assert.equal(dev.sidetoneActive, false);
  dev.setInput("paddle-tip", false, 4050);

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

  dev.setInput("button-4", true, 11100);
  dev.setInput("button-4", false, 11120);
  assert.equal(dev.menu.level, 1);

  dev.setInput("button-4", true, 11200);
  dev.setInput("button-4", false, 11220);
  assert.equal(dev.menu.level, 2);

  dev.setInput("button-3", true, 11300);
  dev.setInput("button-3", false, 11320);
  assert.equal(dev.config.settings.mode, "a");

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

  dev.execCommand("/wpm 20 10", 5100);
  dev.setKnob("speed-knob", 1.0, 5110);
  assert.equal(dev.config.settings.wpm, 35);
  assert.equal(dev.config.settings.wordWpm, 18);
});

test("VirtualHaliKey MIDI+ supports 3 TRRS inputs, /sendmsg over Note 30, and rejects Pro-only commands", () => {
  const dev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "midi-plus", deviceId: "M2P9" });
  assert.equal(dev.config.settings.ledbrightness, 100);
  assert.match(dev.execCommand("/show", 1010), /HaliKey MIDI firmware/);
  assert.match(dev.execCommand("/mode b", 1020), /Error:/);
  assert.match(dev.execCommand("/tone 600", 1030), /Error:/);

  // Map sleeve to PTT with TRRS plug
  dev.plugs.paddles = "trrs";
  dev.execCommand("/map paddle-sleeve ptt", 1050);
  dev.execCommand("/save", 1050);
  dev.boot(1100);
  assert.equal(dev.disabledInputs.has("paddle-sleeve"), false);

  dev.setInput("paddle-sleeve", true, 1200);
  assert.equal(dev.midiState.ptt, true);
  dev.setInput("paddle-sleeve", false, 1250);
  assert.equal(dev.midiState.ptt, false);

  // Paddles emit raw Notes 20/21 with no local hardware sidetone
  dev.setInput("paddle-tip", true, 1300);
  assert.equal(dev.midiState.dit, true);
  assert.equal(dev.midiState.straight, false);
  assert.equal(dev.sidetoneActive, false);
  dev.setInput("paddle-tip", false, 1340);

  // Stored message sends timed CW over Note 30
  dev.execCommand("/msg 1 e", 1400);
  dev.execCommand("/sendmsg 1", 1500);
  dev.step(1510);
  assert.equal(dev.midiState.straight, true);
  dev.step(1600);
  assert.equal(dev.midiState.straight, false);
});

test("VirtualHaliKey original MIDI asserts PTT on Tip when /ptttip on and stops when /ptttip off", () => {
  const dev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "midi", deviceId: "M1D4" });
  assert.equal(dev.config.settings.ptttip, true);

  dev.setInput("paddle-tip", true, 1100);
  assert.equal(dev.midiState.dit, true);
  assert.equal(dev.midiState.ptt, true);
  dev.setInput("paddle-tip", false, 1150);
  assert.equal(dev.midiState.ptt, false);

  dev.execCommand("/ptttip off", 1200);
  dev.setInput("paddle-tip", true, 1250);
  assert.equal(dev.midiState.dit, true);
  assert.equal(dev.midiState.ptt, false);
});

test("VirtualHaliKey simulates original pre-rewrite MIDI /show output cleanly", () => {
  const dev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "midi", firmwareVersion: "original-midi" });
  const show = dev.execCommand("/show", 1050);
  assert.match(show, /^Built: Mar 23 2026/);
  assert.match(show, /PTT:\s+On/i);
  assert.match(dev.execCommand("/dump", 1060), /Error:/);
});

test("VirtualHaliKeyPro midiEventSeq stays monotonic after midiLog ring buffer wraps", () => {
  const dev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "midi-plus" });
  let t = 1100;
  for (let i = 0; i < 160; i++) {
    dev.setInput("paddle-tip", true, t);
    dev.step(t + 1);
    t += 20;
    dev.setInput("paddle-tip", false, t);
    dev.step(t + 1);
    t += 20;
  }
  assert.equal(dev.midiEventSeq, 320);
  assert.equal(dev.midiLog.length, 250);
  assert.equal(dev.midiLog[dev.midiLog.length - 1].seq, 320);
  assert.equal(dev.midiLog[0].seq, 71);
});

test("VirtualHaliKeyPro supports /status, /msg 111-char truncation, pttlead lead-in, and ptthang=0", () => {
  const dev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "pro", deviceId: "7K3Q" });
  const statusOut = dev.execCommand("/status", 1010);
  assert.match(statusOut, /^status_begin/);
  assert.match(statusOut, /device=pro/);
  assert.match(statusOut, /status_end$/);

  const truncResp = dev.execCommand(`/msg 1 ${"X".repeat(130)}`, 1020);
  assert.match(truncResp, /WARNING: message truncated to 111 characters/);
  assert.equal(dev.config.messages["1"].length, 111);

  // pttlead asserts PTT before keying starts without chopping the first dit
  dev.execCommand("/pttkey on", 1100);
  dev.execCommand("/pttlead 100", 1110);
  dev.execCommand("/ptthang 0", 1120);
  dev.execCommand("/msg 2 e", 1130);
  dev.execCommand("/sendmsg 2", 1200);
  dev.step(1250);
  assert.equal(dev.midiState.ptt, true);
  assert.equal(dev.midiState.straight, false);
  dev.step(1310);
  assert.equal(dev.midiState.ptt, true);
  assert.equal(dev.midiState.straight, true);

  // Farnsworth ratio survives speed knob excursion to 5 WPM and back up
  dev.execCommand("/wpm 20 10", 2000);
  dev.setKnob("speed-knob", 0, 2010);
  dev.setKnob("speed-knob", 0.6, 2020);
  assert.ok(dev.config.settings.wordWpm !== null && dev.config.settings.wordWpm < dev.config.settings.wpm);
});
