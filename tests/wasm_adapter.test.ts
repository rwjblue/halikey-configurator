import test from "node:test";
import assert from "node:assert/strict";

import {
  HALIKEY_SIM_ABI_VERSION,
  WASM_DEVICE_MAP,
  WASM_INPUT_MAP,
  WasmHaliKeyDevice,
  loadWasmSimulatorForRelease,
  resolveArtifactUrl,
} from "../src/lib/sim/wasm_adapter.ts";

function createFakeEmscriptenModule() {
  const calls = [];
  const mod = {
    halikeyHal: null,
    HEAPU8: new Uint8Array(1024),
    _sim_abi_version: () => HALIKEY_SIM_ABI_VERSION,
    _sim_init: (dev, now) => {
      calls.push(["init", dev, now]);
      mod.halikeyHal?.oledText?.("HaliKey Pro", "Iambic B", "20");
    },
    _sim_boot: (now) => calls.push(["boot", now]),
    _sim_tick: (now) => calls.push(["tick", now]),
    _sim_set_input: (id, active) => {
      calls.push(["input", id, active]);
      if (id === WASM_INPUT_MAP["paddle-tip"]) {
        mod.halikeyHal?.midiNote?.(30, Boolean(active), 12);
        mod.halikeyHal?.audio?.({ keyDown: Boolean(active), freq: 600, rampMs: 5, rxGain: 0.7, sidetoneGain: 0.6 });
        mod.halikeyHal?.ledRgb?.(0, active ? 0xfacc15 : 0);
      }
    },
    _sim_set_knob: (id, val) => calls.push(["knob", id, val]),
    _sim_get_oled_fb: () => 64,
    ccall: (name, _ret, _types, args) => {
      calls.push(["ccall", name, ...args]);
      if (name === "sim_serial_rx" && args[0] === "/show") {
        mod.halikeyHal?.serialTx?.("HaliKey Pro firmware 2027-02-01.0");
      }
    },
  };
  return { mod, calls };
}

test("WasmHaliKeyDevice bridges ABI v1 calls, callbacks, LEDs, OLED, and serial TX", () => {
  const { mod, calls } = createFakeEmscriptenModule();
  const dev = new WasmHaliKeyDevice(mod, { deviceModel: "pro", firmwareVersion: "2027-02-01.0", now: 100 });

  assert.deepEqual(calls[0], ["init", WASM_DEVICE_MAP.pro, 100]);
  assert.deepEqual(dev.getOledState(), { topLeft: "HaliKey Pro", bottomLeft: "Iambic B", right: "20" });
  assert.equal(dev.getOledFramebuffer().length, 512);

  dev.setInput("paddle-tip", true);
  assert.equal(dev.midiState.straight, true);
  assert.equal(dev.sidetoneActive, true);
  assert.equal(dev.getLedState().status, "#facc15");
  assert.equal(dev.midiLog[0].deltaMs, 12);

  const out = dev.execCommand("/show");
  assert.equal(out, "HaliKey Pro firmware 2027-02-01.0");
});

test("loadWasmSimulatorForRelease resolves relative artifact URLs and returns null when omitted", async () => {
  assert.equal(
    resolveArtifactUrl("halikey-sim.wasm", "https://example.invalid/releases/2027-02-01.0/schema.json"),
    "https://example.invalid/releases/2027-02-01.0/halikey-sim.wasm",
  );

  const noWasm = await loadWasmSimulatorForRelease({
    url: "https://example.invalid/releases/2026-12-17.0/schema.json",
    schema: { artifacts: { js: null, wasm: null } },
  });
  assert.equal(noWasm, null);

  let locatedWasm = null;
  const { mod } = createFakeEmscriptenModule();
  const loaded = await loadWasmSimulatorForRelease(
    {
      resolvedVersion: "2027-02-01.0",
      url: "https://example.invalid/releases/2027-02-01.0/schema.json",
      schema: { artifacts: { js: "halikey-sim.js", wasm: "halikey-sim.wasm" } },
    },
    {
      deviceModel: "midi-plus",
      importImpl: async (url) => {
        assert.equal(url, "https://example.invalid/releases/2027-02-01.0/halikey-sim.js");
        return {
          default: async ({ locateFile }) => {
            locatedWasm = locateFile("halikey-sim.wasm");
            return mod;
          },
        };
      },
    },
  );
  assert.equal(locatedWasm, "https://example.invalid/releases/2027-02-01.0/halikey-sim.wasm");
  assert.equal(loaded.deviceModel, "midi-plus");
  assert.equal(loaded.isWasm, true);
});
