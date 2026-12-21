import test from "node:test";
import assert from "node:assert/strict";

import { VirtualHaliKeyPro } from "../src/sim/virtual_device.js";
import { CommandApplyError, VirtualTransport, detectCommandError } from "../src/transport.js";

test("detectCommandError flags firmware error lines and ignores normal responses", () => {
  assert.equal(detectCommandError("Mode: b"), null);
  assert.equal(detectCommandError("Settings saved."), null);
  assert.equal(detectCommandError("Error: unknown command \"/bogus\""), 'Error: unknown command "/bogus"');
  assert.equal(detectCommandError("Value out of range (5-60)"), "Value out of range (5-60)");
  assert.equal(detectCommandError("Usage: /map <input> <action>"), "Usage: /map <input> <action>");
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

  // /wpm 25 and /save must NOT have been sent
  assert.deepEqual(sent, ["/mode a", "/boguscmd 123"]);
  // Device should still have unsaved /mode a (not persisted via /save)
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
