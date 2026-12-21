import test from "node:test";
import assert from "node:assert/strict";

import { USB_PID_MIDI, USB_PID_PRO } from "../src/model.js";
import { ReleaseRegistry } from "../src/release_registry.js";
import { VirtualHaliKeyPro } from "../src/sim/virtual_device.js";
import { CommandApplyError, VirtualTransport, detectCommandError } from "../src/transport.js";

test("detectCommandError flags firmware error lines and ignores normal responses", () => {
  assert.equal(detectCommandError("Mode: b"), null);
  assert.equal(detectCommandError("Settings saved."), null);
  assert.equal(detectCommandError("Error: unknown command \"/bogus\""), 'Error: unknown command "/bogus"');
  assert.equal(detectCommandError("Value out of range (5-60)"), "Value out of range (5-60)");
  assert.equal(detectCommandError("Usage: /map <input> <action>"), "Usage: /map <input> <action>");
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

  const legacyDev = new VirtualHaliKeyPro({ now: 1000, deviceModel: "midi", firmwareVersion: "legacy-midi" });
  const legacyTx = new VirtualTransport(legacyDev);
  await legacyTx.connect();
  const legacyState = await legacyTx.readDeviceState(registry);
  assert.equal(legacyState.deviceModel, "midi");
  assert.equal(legacyState.showInfo.legacyFirmware, true);
  assert.equal(legacyState.releaseEntry.resolvedVersion, "legacy-midi");
  assert.equal(legacyState.rawDump, "");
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
