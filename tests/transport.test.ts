import test from "node:test";
import assert from "node:assert/strict";

import { USB_PID_MIDI, USB_PID_PRO } from "../src/lib/model.ts";
import { ReleaseRegistry } from "../src/lib/release_registry.ts";
import { VirtualHaliKeyPro } from "../src/lib/sim/virtual_device.ts";
import { CommandApplyError, VirtualTransport, detectCommandError, extractCommandWarnings } from "../src/lib/transport.ts";
import midiFixture from "./fixtures/midi-2026-12-21.0.json" with { type: "json" };

test("detectCommandError flags firmware error lines and ignores normal responses", () => {
  assert.equal(detectCommandError("Mode: b"), null);
  assert.equal(detectCommandError("Settings saved."), null);
  assert.equal(detectCommandError("DEBUG: message 1 started\nDEBUG: message 1 done"), null);
  assert.equal(detectCommandError("Error: unknown command \"/bogus\""), 'Error: unknown command "/bogus"');
  assert.equal(detectCommandError("Value out of range (5-60)"), "Value out of range (5-60)");
  assert.equal(detectCommandError("Usage: /map <input> <action>"), "Usage: /map <input> <action>");

  // All real 2026-12-21.0 HaliKey MIDI firmware ERROR: lines must be flagged
  for (const errLine of midiFixture.errorResponses) {
    assert.equal(detectCommandError(errLine), errLine);
  }
  // Real WARNING: lines (soft clamps / ignored Pro-only commands) must not abort /save
  for (const warnLine of midiFixture.warningResponses) {
    assert.equal(detectCommandError(warnLine), null);
    assert.equal(extractCommandWarnings(warnLine).length, 1);
  }
  // Echoed CW messages containing words like "must be" / "error" / "invalid" must not false-positive
  assert.equal(detectCommandError("Msg 1 set: rig must be warm"), null);
  assert.equal(detectCommandError("Message 2: invalid error test"), null);
  assert.equal(detectCommandError("DEBUG: invalid token ignored"), null);
});

test("VirtualTransport detects deviceModel, USB PID, and resolves release schema for Pro, MIDI+, and legacy MIDI", async () => {
  const registry = new ReleaseRegistry({ fetchImpl: async () => ({ ok: false }) });

  const proDev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "pro", deviceId: "7K3Q" });
  const proTx = new VirtualTransport(proDev);
  await proTx.connect();
  assert.equal(proTx.usbPid, USB_PID_PRO);
  const proState = await proTx.readDeviceState(registry);
  assert.equal(proState.deviceModel, "pro");
  assert.equal(proState.releaseEntry.source, "bundled");

  const midiPlusDev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "midi-plus", deviceId: "M2P9" });
  const midiPlusTx = new VirtualTransport(midiPlusDev);
  await midiPlusTx.connect();
  assert.equal(midiPlusTx.usbPid, USB_PID_MIDI);
  const midiPlusState = await midiPlusTx.readDeviceState(registry);
  assert.equal(midiPlusState.deviceModel, "midi-plus");
  assert.equal(midiPlusState.config.settings.ledbrightness, 100);

  const origDev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "midi", firmwareVersion: "original-midi" });
  const origTx = new VirtualTransport(origDev);
  await origTx.connect();
  const origState = await origTx.readDeviceState(registry);
  assert.equal(origState.deviceModel, "midi");
  assert.equal(origState.showInfo.legacyFirmware, true);
  assert.equal(origState.releaseEntry.resolvedVersion, "original-midi");
  assert.equal(origState.rawDump, "");
});

test("VirtualTransport.applyCommands stops before /save when firmware rejects a command", async () => {
  const dev = new VirtualHaliKeyPro({ now: 1000 });
  const transport = new VirtualTransport(dev);
  await transport.connect();

  const sent = [];
  transport.onLog(({ dir, text }) => {
    if (dir === "tx") sent.push(text);
  });

  await assert.rejects(
    () => transport.applyCommands(["/mode a", "/boguscmd 123", "/wpm 25"], { save: true }),
    (err) => {
      assert.ok(err instanceof CommandApplyError);
      assert.equal(err.command, "/boguscmd 123");
      assert.equal(err.appliedCount, 1);
      return true;
    }
  );

  assert.deepEqual(sent, ["/mode a", "/boguscmd 123"]);
  assert.equal(dev.dirty, true);
  assert.equal(dev.savedConfig.settings.mode, "b");
});

test("expectDisconnect overrides the disconnect reason cleanly on planned reboots", async () => {
  const dev = new VirtualHaliKeyPro({ now: 1000 });
  const transport = new VirtualTransport(dev);
  await transport.connect();

  let receivedReason = null;
  transport.onDisconnect((r) => { receivedReason = r; });

  transport.expectDisconnect("Rebooting cleanly...");
  await transport.disconnect();
  assert.equal(receivedReason, "Rebooting cleanly...");
});

test("readDeviceState rejects silent non-HaliKey serial responses", async () => {
  const dev = new VirtualHaliKeyPro({ now: 1000 });
  const transport = new VirtualTransport(dev);
  await transport.connect();
  transport.sendCommand = async () => "";
  await assert.rejects(() => transport.readDeviceState(), /did not respond like a HaliKey/);
});
