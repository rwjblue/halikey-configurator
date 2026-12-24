import test from "node:test";
import assert from "node:assert/strict";

import {
  UF2_FAMILIES,
  parseInfoUf2Chip,
  parseUf2Families,
  supportsBootselCommand,
  validateUf2ForChip,
} from "../src/flasher.js";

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
