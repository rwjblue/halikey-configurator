import test from "node:test";
import assert from "node:assert/strict";

import { getDeviceSettingDefs } from "../src/lib/model.ts";
import { ReleaseRegistry, compareFirmwareVersions } from "../src/lib/release_registry.ts";

test("compareFirmwareVersions orders YYYY-MM-DD.N strings accurately", () => {
  assert.ok(compareFirmwareVersions("2026-12-17.0", "2027-01-05.0") < 0);
  assert.ok(compareFirmwareVersions("2027-01-05.1", "2027-01-05.0") > 0);
  assert.equal(compareFirmwareVersions("2026-12-17.0", "2026-12-17.0"), 0);
  assert.equal(compareFirmwareVersions("legacy-midi", "2026-12-17.0"), null);
});

test("ReleaseRegistry fetches remote index.json and per-version schema.json, caching results", async () => {
  const hits = [];
  const fakeFetch = async (url) => {
    hits.push(url);
    if (url.endsWith("/index.json")) {
      return {
        ok: true,
        json: async () => ({
          schema: "halikey-release-index-v1",
          latest: "2027-02-01.0",
          releases: [
            { version: "2027-02-01.0", label: "2027-02-01.0 (Latest)" },
            { version: "2026-12-17.0", label: "2026-12-17.0 (Initial Unified)" },
          ],
        }),
      };
    }
    if (url.endsWith("/2026-12-17.0/schema.json")) {
      return {
        ok: true,
        json: async () => ({
          schema: "halikey-release-schema-v1",
          version: "2026-12-17.0",
          devices: {
            pro: { settings: ["mode", "wpm"], digitalInputs: ["paddle-tip", "paddle-ring"], knobInputs: [] },
            midi: {
              settings: ["wpm", "ptttip"],
              digitalInputs: ["paddle-tip", "paddle-ring"],
              knobInputs: [],
              settingOverrides: { wpm: { max: 50 } },
            },
          },
        }),
      };
    }
    return { ok: false };
  };

  const registry = new ReleaseRegistry({
    releaseBaseUrl: "https://example.invalid/releases",
    fetchImpl: fakeFetch,
  });

  const idx = await registry.loadIndex();
  assert.equal(idx.source, "remote");
  assert.equal(idx.latest, "2027-02-01.0");
  assert.ok(idx.releases.some((r) => r.version === "2027-02-01.0"));

  const rel = await registry.resolveRelease("2026-12-17.0");
  assert.equal(rel.source, "remote");
  assert.equal(rel.resolvedVersion, "2026-12-17.0");
  assert.equal(rel.updateAvailable, true);
  assert.equal(rel.latestVersion, "2027-02-01.0");

  // Confirm per-release settingOverrides propagate into getDeviceSettingDefs
  const defs = getDeviceSettingDefs("midi", rel.schema);
  assert.deepEqual(defs.map((d) => d.key).sort(), ["ptttip", "wpm"]);
  assert.equal(defs.find((d) => d.key === "wpm").max, 50);

  // Second call uses cache (no extra network fetch)
  const hitCountBefore = hits.length;
  await registry.resolveRelease("2026-12-17.0");
  assert.equal(hits.length, hitCountBefore);
});

test("ReleaseRegistry falls back cleanly to bundled schema when offline or version unpublished", async () => {
  const offlineFetch = async () => { throw new Error("network offline"); };
  const registry = new ReleaseRegistry({ fetchImpl: offlineFetch });

  const idx = await registry.loadIndex();
  assert.equal(idx.source, "bundled");

  const exact = await registry.resolveRelease("2026-12-21.0");
  assert.equal(exact.source, "bundled");
  assert.equal(exact.updateAvailable, false);

  const fallback = await registry.resolveRelease("2026-11-01.0");
  assert.equal(fallback.source, "bundled-fallback");
  assert.equal(fallback.requestedVersion, "2026-11-01.0");
  assert.equal(fallback.resolvedVersion, "2026-12-21.0");
  assert.equal(fallback.updateAvailable, true);
});

test("ReleaseRegistry reads /flasher/current.json for latest version and SHA-256 manifest", async () => {
  const fakeFetch = async (url) => {
    if (url.endsWith("/current.json")) {
      return {
        ok: true,
        json: async () => ({
          name: "2027-01-10.0",
          commit: "4ab5cbd",
          file: "halikey-2027-01-10.0.uf2",
          sha256: "5b1641c88baa3a3e62596d48cd17fc619c8e4324b0f4f9184b206bdecf8fdabe",
          built: "2027-01-10T12:00",
        }),
      };
    }
    return { ok: false };
  };

  const registry = new ReleaseRegistry({
    releaseBaseUrl: "https://example.invalid/releases",
    flasherBaseUrl: "https://example.invalid/flasher",
    fetchImpl: fakeFetch,
  });

  const idx = await registry.loadIndex();
  assert.equal(idx.latest, "2027-01-10.0");
  assert.equal(registry.getLatestVersion(), "2027-01-10.0");
  assert.equal(
    registry.getCurrentManifest()?.sha256,
    "5b1641c88baa3a3e62596d48cd17fc619c8e4324b0f4f9184b206bdecf8fdabe",
  );

  // Cached release resolved before loadIndex() refreshes updateAvailable dynamically after loadIndex()
  let indexReady = false;
  const raceRegistry = new ReleaseRegistry({
    releaseBaseUrl: "https://example.invalid/releases",
    flasherBaseUrl: "https://example.invalid/flasher",
    fetchImpl: async (url) => {
      if (indexReady && url.endsWith("/current.json")) {
        return { ok: true, json: async () => ({ name: "2027-03-01.0" }) };
      }
      return { ok: false };
    },
  });
  const beforeIdx = await raceRegistry.resolveRelease("2026-12-21.0");
  assert.equal(beforeIdx.updateAvailable, false);
  indexReady = true;
  await raceRegistry.loadIndex();
  const afterIdx = await raceRegistry.resolveRelease("2026-12-21.0");
  assert.equal(afterIdx.updateAvailable, true);
  assert.equal(afterIdx.latestVersion, "2027-03-01.0");

  // Direct resolveRelease("original-midi") works even without { legacy: true }
  const orig = await raceRegistry.resolveRelease("original-midi");
  assert.equal(orig.resolvedVersion, "original-midi");
  assert.equal(orig.schema.legacy, true);
});
