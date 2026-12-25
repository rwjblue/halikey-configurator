import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_UF2_URL,
  UF2_FAMILIES,
  fetchUf2Binary,
  parseInfoUf2Chip,
  parseUf2Families,
  sha256Hex,
  supportsBootselCommand,
  validateUf2ForChip,
  verifyUf2Sha256,
} from "../src/lib/flasher.ts";

function makeUf2Block(familyId = null) {
  const buf = new ArrayBuffer(512);
  const v = new DataView(buf);
  v.setUint32(0, 0x0a324655, true); // magic0
  v.setUint32(4, 0x9e5d5157, true); // magic1
  v.setUint32(8, familyId !== null ? 0x00002000 : 0, true); // flags
  if (familyId !== null) v.setUint32(28, familyId, true);
  v.setUint32(508, 0x0ab16f30, true); // magicEnd
  return new Uint8Array(buf);
}

function concatBlocks(...blocks) {
  const out = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
  let off = 0;
  for (const b of blocks) {
    out.set(b, off);
    off += b.length;
  }
  return out.buffer;
}

test("parseUf2Families and validateUf2ForChip validate universal RP2040+RP2350 UF2 images", () => {
  const universal = concatBlocks(
    makeUf2Block(UF2_FAMILIES.rp2040[0]),
    makeUf2Block(UF2_FAMILIES.rp2350[0]),
  );
  const fams = parseUf2Families(universal);
  assert.equal(fams.size, 2);
  assert.equal(validateUf2ForChip(universal, "rp2040").ok, true);
  assert.equal(validateUf2ForChip(universal, "rp2350").ok, true);

  const rp2040Only = concatBlocks(makeUf2Block(UF2_FAMILIES.rp2040[0]));
  assert.equal(validateUf2ForChip(rp2040Only, "rp2040").ok, true);
  const mismatch = validateUf2ForChip(rp2040Only, "rp2350");
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.error, /RP2350/);

  assert.equal(parseUf2Families(new ArrayBuffer(100)), null);
  assert.equal(validateUf2ForChip(new ArrayBuffer(512)).ok, false);

  // A UF2 image with no family IDs must fail when a specific RP2040/RP2350 chip is required
  const noFamily = concatBlocks(makeUf2Block(null));
  assert.equal(validateUf2ForChip(noFamily, "rp2040").ok, false);
  assert.equal(validateUf2ForChip(noFamily, "rp2350").ok, false);
});

test("parseInfoUf2Chip detects RP2040 and RP2350 from INFO_UF2.TXT", () => {
  assert.equal(parseInfoUf2Chip("UF2 Bootloader v3.0\nModel: Raspberry Pi RP2\nBoard-ID: RPI-RP2"), "rp2040");
  assert.equal(parseInfoUf2Chip("UF2 Bootloader\nModel: Raspberry Pi RP2350\nBoard-ID: RP2350"), "rp2350");
  assert.equal(parseInfoUf2Chip("Unrelated file"), null);
});

test("supportsBootselCommand enables /bootsel on 2026-12-21.0 and newer", () => {
  assert.equal(supportsBootselCommand("2026-12-21.0"), true);
  assert.equal(supportsBootselCommand("2027-01-05.0"), true);
  assert.equal(supportsBootselCommand("2026-12-17.0"), false);
  assert.equal(supportsBootselCommand("Original (Mar 23 2026 18:59:31)"), false);
});

test("verifyUf2Sha256 and fetchUf2Binary validate downloaded UF2 against current.json sha256", async () => {
  const universal = concatBlocks(
    makeUf2Block(UF2_FAMILIES.rp2040[0]),
    makeUf2Block(UF2_FAMILIES.rp2350[0]),
  );
  const digest = await sha256Hex(universal);
  assert.equal(digest.length, 64);

  const okRes = await verifyUf2Sha256(universal, digest.toUpperCase());
  assert.equal(okRes.ok, true);
  assert.equal(okRes.skipped, false);
  assert.equal(okRes.actual, digest);

  const badRes = await verifyUf2Sha256(universal, "0".repeat(64));
  assert.equal(badRes.ok, false);
  assert.match(badRes.error, /SHA-256 checksum mismatch/);

  // fetchUf2Binary automatically pulls current.json for DEFAULT_UF2_URL and verifies SHA-256
  const goodFetch = async (url) => {
    if (url.endsWith("/current.json")) {
      return { ok: true, json: async () => ({ name: "2026-12-21.0", sha256: digest }) };
    }
    return { ok: true, arrayBuffer: async () => universal };
  };
  const fetched = await fetchUf2Binary(DEFAULT_UF2_URL, { fetchImpl: goodFetch });
  assert.equal(fetched.sha256Verified, true);
  assert.equal(fetched.sha256, digest);
  assert.equal(fetched.releaseName, "2026-12-21.0");

  // Tampered binary fails loudly before flashing
  const tamperedFetch = async (url) => {
    if (url.endsWith("/current.json")) {
      return { ok: true, json: async () => ({ name: "2026-12-21.0", sha256: "f".repeat(64) }) };
    }
    return { ok: true, arrayBuffer: async () => universal };
  };
  await assert.rejects(
    () => fetchUf2Binary(DEFAULT_UF2_URL, { fetchImpl: tamperedFetch }),
    /SHA-256 checksum mismatch/,
  );
});
