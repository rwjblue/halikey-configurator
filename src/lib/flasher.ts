/**
 * Built-in browser UF2 Firmware Updater for HaliKey MIDI, MIDI+, and Pro.
 *
 * Implements the RP2040 / RP2350 UF2 flashing workflow directly inside the
 * configurator (modeled on Halibut Electronics' RPI_Uploader v1.2 + unified
 * `/bootsel` command):
 *   1. Enter BOOTSEL mode via `/bootsel` (on 2026-12-21.0+) or 1200-bps touch.
 *   2. Select and verify the `RPI-RP2` (MIDI/MIDI+) or `RP2350` (Pro) drive
 *      using File System Access API (`INFO_UF2.TXT` board check).
 *   3. Fetch `firmware-current.uf2` from Halibut Electronics' HaliKey-Releases
 *      (or pick a local `.uf2`), validate UF2 magic & chip family IDs, and
 *      write cleanly (handling Chrome's `.crswap` reboot-during-close race).
 *
 * Pure UF2 parsing helpers are DOM-free and unit-tested in Node.
 */

import { USB_PID_MIDI, USB_PID_PRO, USB_VID } from "./model.ts";
import { DEFAULT_FLASHER_BASE_URL, compareFirmwareVersions } from "./release_registry.ts";

export const DEFAULT_UF2_URL = `${DEFAULT_FLASHER_BASE_URL}/firmware-current.uf2`;
export const DEFAULT_CURRENT_JSON_URL = `${DEFAULT_FLASHER_BASE_URL}/current.json`;

const UF2_MAGIC_START0 = 0x0a324655; // "UF2\n"
const UF2_MAGIC_START1 = 0x9e5d5157;
const UF2_MAGIC_END = 0x0ab16f30;
const UF2_FLAG_FAMILY_ID_PRESENT = 0x00002000;

export const UF2_FAMILIES = Object.freeze({
  rp2040: Object.freeze([0xe48bff56]),
  rp2350: Object.freeze([0xe48bff59, 0xe48bff5a, 0xe48bff5b]), // ARM-S, RISC-V, ARM-NS
});

/**
 * Parse a UF2 ArrayBuffer and return the Set of family IDs present,
 * or null if the buffer is not a valid UF2 image.
 */
export function parseUf2Families(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 512 || arrayBuffer.byteLength % 512 !== 0) {
    return null;
  }
  const view = new DataView(arrayBuffer);
  const families = new Set();
  for (let off = 0; off < arrayBuffer.byteLength; off += 512) {
    const m0 = view.getUint32(off + 0, true);
    const m1 = view.getUint32(off + 4, true);
    const mEnd = view.getUint32(off + 508, true);
    if (m0 !== UF2_MAGIC_START0 || m1 !== UF2_MAGIC_START1 || mEnd !== UF2_MAGIC_END) {
      return null;
    }
    const flags = view.getUint32(off + 8, true);
    if (flags & UF2_FLAG_FAMILY_ID_PRESENT) {
      families.add(view.getUint32(off + 28, true));
    }
  }
  return families;
}

/**
 * Detect chip family ('rp2040' | 'rp2350' | null) from INFO_UF2.TXT content.
 */
export function parseInfoUf2Chip(infoText) {
  const text = String(infoText || "");
  const board = (text.match(/Board-ID:\s*(\S+)/i) || [])[1] || "";
  if (/RP2350/i.test(board) || /RP2350/i.test(text)) return "rp2350";
  if (/RPI-RP2/i.test(board) || /RP2040/i.test(text) || /RPI-RP2/i.test(text)) return "rp2040";
  return null;
}

/**
 * Verify a UF2 ArrayBuffer is valid and compatible with `chip` (if known).
 */
export function validateUf2ForChip(arrayBuffer, chip = null) {
  const families = parseUf2Families(arrayBuffer);
  if (!families) {
    return { ok: false, error: "File is not a valid UF2 firmware image (bad block size or magic bytes).", families: null };
  }
  if (chip && UF2_FAMILIES[chip]) {
    const supported = families.size > 0 && UF2_FAMILIES[chip].some((id) => families.has(id));
    if (!supported) {
      return {
        ok: false,
        error: `This UF2 file does not contain firmware blocks for ${chip.toUpperCase()}. Refusing to write.`,
        families,
      };
    }
  }
  return { ok: true, error: null, families };
}

/**
 * Determine whether a firmware version supports the `/bootsel` command (2026-12-21.0+).
 */
export function supportsBootselCommand(firmwareVersion) {
  const cmp = compareFirmwareVersions(firmwareVersion, "2026-12-21.0");
  return cmp !== null && cmp >= 0;
}

export function isFlasherSupported() {
  return typeof window !== "undefined" && Boolean(window.showDirectoryPicker);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createSerialReconnectWatcher(timeoutMs, sinceMs) {
  if (typeof navigator === "undefined" || !navigator.serial) {
    return { promise: Promise.resolve(false), cancel() {} };
  }
  let settled = false;
  let timer = null;
  let onConnect = null;
  let resolveFn = null;
  const cleanup = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (onConnect) {
      try { navigator.serial.removeEventListener("connect", onConnect); } catch {}
      onConnect = null;
    }
  };
  const finish = (ok) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolveFn?.(ok);
  };
  const promise = new Promise((resolve) => {
    resolveFn = resolve;
    onConnect = (ev) => {
      if (Date.now() < sinceMs) return;
      const info = ev?.target?.getInfo ? ev.target.getInfo() : {};
      if (info.usbVendorId && info.usbVendorId !== USB_VID) return;
      finish(true);
    };
    navigator.serial.addEventListener("connect", onConnect);
    timer = setTimeout(() => finish(false), timeoutMs);
  });
  return { promise, cancel: () => finish(false) };
}

/**
 * Trigger 1200-bps bootloader touch on a newly picked serial port (when not already connected).
 */
export async function pickAndEnterBootselStandalone({ onLog = null, showAllPorts = false } = {}) {
  if (typeof navigator === "undefined" || !navigator.serial) {
    throw new Error("WebSerial is required to reboot into bootloader mode (use Chrome or Edge).");
  }
  onLog?.("Select your HaliKey serial port in the browser dialog…");
  const options = showAllPorts
    ? {}
    : {
        filters: [
          { usbVendorId: USB_VID, usbProductId: USB_PID_PRO },
          { usbVendorId: USB_VID, usbProductId: USB_PID_MIDI },
        ],
      };
  const port = await navigator.serial.requestPort(options);
  try {
    onLog?.("Opening port at 1200 bps…");
    await port.open({ baudRate: 1200 });
    if (port.setSignals) {
      try {
        await port.setSignals({ dataTerminalReady: false, requestToSend: false });
        await sleep(20);
        await port.setSignals({ dataTerminalReady: true, requestToSend: false });
        await sleep(20);
        await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      } catch (sigErr) {
        onLog?.(`Note: signal toggle skipped (${sigErr?.message || sigErr}); device may still reboot.`);
      }
    }
    await port.close();
    onLog?.("1200-bps touch sent. Look for the RPI-RP2 (MIDI) or RP2350 (Pro) USB drive.");
  } catch (err) {
    const msg = String(err?.message || err).toLowerCase();
    if (msg.includes("lost") || msg.includes("disconnected") || msg.includes("pipe") || msg.includes("transfer") || msg.includes("timed out")) {
      onLog?.("Serial port disconnected during 1200-bps touch — board is entering BOOTSEL mode.");
    } else {
      throw err;
    }
  }
}

/**
 * Prompt the user to pick the RPI-RP2 or RP2350 USB drive and verify INFO_UF2.TXT.
 */
export async function pickBootloaderDrive({ onLog = null } = {}) {
  if (!isFlasherSupported()) {
    throw new Error("Picking a USB drive requires Chrome or Edge (File System Access API).");
  }
  const dirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
  let verified = false;
  let chip = null;
  let boardId = "";
  try {
    const infoHandle = await dirHandle.getFileHandle("INFO_UF2.TXT");
    const infoText = await (await infoHandle.getFile()).text();
    boardId = (infoText.match(/Board-ID:\s*(\S+)/i) || [])[1] || "";
    chip = parseInfoUf2Chip(infoText);
    verified = Boolean(chip);
    if (verified) {
      onLog?.(`Verified bootloader drive (${boardId || chip}).`);
    } else {
      onLog?.(`Found INFO_UF2.TXT (${boardId || "unknown board"}), but it is not an RP2040 / RP2350 bootloader drive.`);
    }
  } catch {
    onLog?.("Warning: INFO_UF2.TXT not found — make sure you picked the root of RPI-RP2 or RP2350.");
  }
  return { dirHandle, verified, chip, boardId };
}

/**
 * Compute lowercase hex SHA-256 digest of an ArrayBuffer / Uint8Array using Web Crypto.
 * Returns null if Web Crypto subtle digest is unavailable (e.g. non-secure HTTP origin).
 */
export async function sha256Hex(buffer) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") return null;
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verify an ArrayBuffer against an expected SHA-256 hex string (from current.json).
 */
export async function verifyUf2Sha256(arrayBuffer, expectedSha256) {
  const expected = String(expectedSha256 || "").trim().toLowerCase();
  if (!expected) {
    return { ok: true, skipped: true, actual: null, expected: null, error: null };
  }
  const actual = await sha256Hex(arrayBuffer);
  if (!actual) {
    return { ok: true, skipped: true, actual: null, expected, error: null };
  }
  if (actual !== expected) {
    return {
      ok: false,
      skipped: false,
      actual,
      expected,
      error: `UF2 SHA-256 checksum mismatch (expected ${expected.slice(0, 12)}…, got ${actual.slice(0, 12)}…). Refusing to flash.`,
    };
  }
  return { ok: true, skipped: false, actual, expected, error: null };
}

/**
 * Fetch HaliKey-Releases' /flasher/current.json metadata ({ name, commit, file, sha256, built }).
 */
export async function fetchCurrentManifest(url = DEFAULT_CURRENT_JSON_URL, { fetchImpl = null } = {}) {
  const doFetch = fetchImpl || (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
  if (!doFetch) return null;
  try {
    const res = await doFetch(url, { cache: "no-cache" });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || typeof json !== "object") return null;
    return {
      name: typeof json.name === "string" ? json.name.trim() : null,
      commit: typeof json.commit === "string" ? json.commit.trim() : null,
      file: typeof json.file === "string" ? json.file.trim() : null,
      sha256: typeof json.sha256 === "string" ? json.sha256.trim().toLowerCase() : null,
      built: typeof json.built === "string" ? json.built.trim() : null,
    };
  } catch {
    return null;
  }
}

/**
 * Fetch a UF2 binary from URL, validate UF2 structure, and verify its SHA-256
 * against current.json when available.
 */
export async function fetchUf2Binary(
  url = DEFAULT_UF2_URL,
  { onLog = null, expectedSha256 = null, currentManifestUrl = DEFAULT_CURRENT_JSON_URL, fetchImpl = null } = {},
) {
  const doFetch = fetchImpl || (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
  if (!doFetch) throw new Error("Fetch API is not available in this environment.");

  let expected = expectedSha256 ? String(expectedSha256).trim().toLowerCase() : null;
  let releaseName = null;
  if (!expected && url === DEFAULT_UF2_URL && currentManifestUrl) {
    const manifest = await fetchCurrentManifest(currentManifestUrl, { fetchImpl: doFetch });
    if (manifest?.sha256) expected = manifest.sha256;
    if (manifest?.name) releaseName = manifest.name;
  }

  onLog?.(`Fetching firmware from ${url}…`);
  const res = await doFetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Failed to fetch UF2 (HTTP ${res.status}).`);
  const arrayBuffer = await res.arrayBuffer();
  const check = validateUf2ForChip(arrayBuffer);
  if (!check.ok) throw new Error(check.error);

  const shaCheck = await verifyUf2Sha256(arrayBuffer, expected);
  if (!shaCheck.ok) throw new Error(shaCheck.error);
  const sha256Verified = Boolean(expected && !shaCheck.skipped && shaCheck.ok);

  const name = (() => {
    try { return new URL(url).pathname.split("/").pop() || "firmware.uf2"; } catch { return "firmware.uf2"; }
  })();
  const shaNote = sha256Verified ? `, SHA-256 verified (${shaCheck.actual.slice(0, 12)}…)` : "";
  onLog?.(`Fetched ${name} (${(arrayBuffer.byteLength / 1024).toFixed(1)} KiB, ${check.families.size} chip ${check.families.size === 1 ? "family" : "families"}${shaNote}).`);
  return { arrayBuffer, name, families: check.families, sha256: shaCheck.actual, sha256Verified, releaseName };
}

/**
 * Write a validated UF2 image onto the selected bootloader drive.
 * Handles the expected Chrome `.crswap` error when RP2040/RP2350 reboots mid-close.
 */
export async function writeUf2ToDrive({ dirHandle, chip = null, arrayBuffer, filename = "firmware.uf2", onLog = null }) {
  const check = validateUf2ForChip(arrayBuffer, chip);
  if (!check.ok) throw new Error(check.error);

  const writeStart = Date.now();
  const reconnectWatcher = createSerialReconnectWatcher(15000, writeStart);
  let writeCompleted = false;
  try {
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    onLog?.(`Writing ${(arrayBuffer.byteLength / 1024).toFixed(1)} KiB to ${filename}…`);
    await writable.write(arrayBuffer);
    writeCompleted = true;
    await writable.close();
    reconnectWatcher.cancel();
    onLog?.("UF2 written cleanly! Your HaliKey should reboot now.");
    return { ok: true, confirmedReboot: true };
  } catch (err) {
    if (writeCompleted) {
      onLog?.(`Drive disconnected during finish (${err?.name || "Error"}: ${err?.message || err}) — usually means the board already flashed and rebooted! Waiting up to 15s for USB serial to reappear…`);
      const back = await reconnectWatcher.promise;
      if (back) {
        onLog?.("HaliKey reconnected over USB serial — firmware update succeeded!");
        return { ok: true, confirmedReboot: true };
      }
      onLog?.("UF2 payload finished transferring, though no USB reconnect event arrived within 15s. Check if the drive unmounted and the LED flashed R→G→B, or reconnect manually.");
      return { ok: true, confirmedReboot: false };
    }
    reconnectWatcher.cancel();
    const hint = String(err?.message || "").toLowerCase().includes("security")
      ? " On macOS, check System Settings → Privacy & Security → Files and Folders → allow Chrome/Edge access to Removable Volumes."
      : "";
    throw new Error(`Failed to write UF2: ${err?.message || err}.${hint}`);
  }
}
