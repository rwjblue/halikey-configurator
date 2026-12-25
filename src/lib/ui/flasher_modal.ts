/**
 * Built-in UF2 Firmware Updater modal controller (BOOTSEL reboot, bootloader
 * drive verification, SHA-256 validated UF2 fetch, and drive write).
 */

import {
  DEFAULT_UF2_URL,
  fetchUf2Binary,
  isFlasherSupported,
  pickAndEnterBootselStandalone,
  pickBootloaderDrive,
  supportsBootselCommand,
  validateUf2ForChip,
  writeUf2ToDrive,
} from "../flasher.ts";

const $ = (id: string) => document.getElementById(id) as any;

export interface FlasherModalDeps {
  getTransport: () => any;
  getDeviceShowInfo: () => any;
  getActiveReleaseEntry: () => any;
  releaseRegistry: any;
  getShowAllPorts: () => boolean;
  setConnStatus: (msg: string, err?: string) => void;
}

export function initFlasherModal(deps: FlasherModalDeps) {
  let flasherDrive: any = null;
  let flasherUf2: any = null;

  function logFlasher(line: string) {
    const el = $("flasher-log");
    const ts = new Date().toLocaleTimeString();
    el.textContent += `[${ts}] ${line}\n`;
    el.scrollTop = el.scrollHeight;
  }

  function updateFlasherButtons() {
    $("btn-flasher-write").disabled = !(flasherDrive && flasherUf2);
  }

  async function loadLatestUf2() {
    $("flasher-error").textContent = "";
    $("flasher-uf2-badge").textContent = "Fetching…";
    try {
      const uf2Url = deps.getActiveReleaseEntry()?.schema?.artifacts?.uf2 || DEFAULT_UF2_URL;
      const expectedSha256 = uf2Url === DEFAULT_UF2_URL
        ? (deps.releaseRegistry?.getCurrentManifest?.()?.sha256 || null)
        : null;
      flasherUf2 = await fetchUf2Binary(uf2Url, { onLog: logFlasher, expectedSha256 });
      const sizeKb = (flasherUf2.arrayBuffer.byteLength / 1024).toFixed(0);
      $("flasher-uf2-badge").textContent = flasherUf2.sha256Verified
        ? `${flasherUf2.name} (${sizeKb} KiB · SHA-256 ✓)`
        : `${flasherUf2.name} (${sizeKb} KiB)`;
      $("flasher-uf2-badge").className = "badge badge-accent";
    } catch (err: any) {
      flasherUf2 = null;
      $("flasher-uf2-badge").textContent = "Fetch failed";
      $("flasher-uf2-badge").className = "badge";
      $("flasher-error").textContent = err?.message || "Could not download latest UF2. You can still load a local .uf2 file.";
    }
    updateFlasherButtons();
  }

  function open() {
    const transport = deps.getTransport();
    flasherDrive = null;
    $("flasher-log").textContent = "";
    $("flasher-error").textContent = "";
    $("flasher-step-1").classList.remove("is-done");
    $("flasher-step-2").classList.remove("is-done");
    $("flasher-step-3").classList.remove("is-done");
    $("flasher-bootsel-badge").textContent = transport?.kind === "webserial" ? `Connected (${transport.label})` : "Pick port";
    $("flasher-drive-badge").textContent = "Not picked";
    $("flasher-drive-badge").className = "badge";
    const latest = deps.releaseRegistry?.getLatestVersion?.() || "2026-12-21.0";
    $("flasher-subtitle").innerHTML = `Latest unified firmware: <code>${latest}</code> — one <code>.uf2</code> works on HaliKey MIDI, MIDI+, and Pro (Chrome/Edge desktop).`;

    if (!isFlasherSupported()) {
      $("flasher-error").textContent = "Built-in USB drive writing requires Chrome or Edge on desktop. You can still download the .uf2 and drag-and-drop it onto the RPI-RP2 / RP2350 drive manually.";
    }

    $("dialog-firmware-flasher").showModal();
    if (!flasherUf2) {
      loadLatestUf2();
    } else {
      updateFlasherButtons();
    }
  }

  $("btn-intro-flasher").addEventListener("click", open);
  $("btn-open-flasher").addEventListener("click", open);
  $("btn-flasher-close").addEventListener("click", () => $("dialog-firmware-flasher").close());
  $("btn-flasher-refetch").addEventListener("click", loadLatestUf2);

  $("btn-flasher-bootsel").addEventListener("click", async () => {
    const transport = deps.getTransport();
    const deviceShowInfo = deps.getDeviceShowInfo();
    $("flasher-error").textContent = "";
    $("flasher-bootsel-badge").textContent = "Rebooting…";
    try {
      if (transport?.kind === "webserial" && transport.connected) {
        const useCmd = !deviceShowInfo?.legacyFirmware && supportsBootselCommand(deviceShowInfo?.firmware);
        await transport.enterBootsel({ useCommand: useCmd, onLog: logFlasher });
      } else {
        await pickAndEnterBootselStandalone({
          onLog: logFlasher,
          showAllPorts: deps.getShowAllPorts(),
        });
      }
      $("flasher-bootsel-badge").textContent = "Sent — check for drive";
      $("flasher-bootsel-badge").className = "badge badge-accent";
      $("flasher-step-1").classList.add("is-done");
    } catch (err: any) {
      $("flasher-bootsel-badge").textContent = "Retry";
      $("flasher-error").textContent = err?.message || "Could not trigger bootloader mode.";
    }
  });

  $("btn-flasher-pick-drive").addEventListener("click", async () => {
    $("flasher-error").textContent = "";
    try {
      const picked = await pickBootloaderDrive({ onLog: logFlasher });
      flasherDrive = picked;
      const label = picked.chip === "rp2350"
        ? "RP2350 (HaliKey Pro)"
        : picked.chip === "rp2040"
          ? "RPI-RP2 (HaliKey MIDI)"
          : picked.verified ? "Bootloader drive" : "Unverified folder";
      $("flasher-drive-badge").textContent = picked.verified ? `${label} ✓` : `${label} (no INFO_UF2.TXT)`;
      $("flasher-drive-badge").className = picked.verified ? "badge badge-accent" : "badge";
      $("flasher-step-2").classList.toggle("is-done", picked.verified);
      if (!picked.verified) {
        $("flasher-error").textContent = "Selected folder does not contain INFO_UF2.TXT. Pick the root of the RPI-RP2 or RP2350 USB drive.";
      }
      updateFlasherButtons();
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        $("flasher-error").textContent = err?.message || "Drive selection failed.";
      }
    }
  });

  $("btn-flasher-local-uf2").addEventListener("click", () => $("file-flasher-uf2").click());
  $("file-flasher-uf2").addEventListener("change", async (e: any) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    $("flasher-error").textContent = "";
    try {
      const buf = await file.arrayBuffer();
      const check = validateUf2ForChip(buf, flasherDrive?.chip || null);
      if (!check.ok) throw new Error(check.error);
      flasherUf2 = { arrayBuffer: buf, name: file.name, families: check.families };
      $("flasher-uf2-badge").textContent = `${file.name} (${(buf.byteLength / 1024).toFixed(0)} KiB)`;
      $("flasher-uf2-badge").className = "badge badge-accent";
      logFlasher(`Loaded local UF2: ${file.name} (${(buf.byteLength / 1024).toFixed(1)} KiB).`);
    } catch (err: any) {
      $("flasher-error").textContent = err?.message || "Invalid UF2 file.";
    }
    updateFlasherButtons();
  });

  $("btn-flasher-write").addEventListener("click", async () => {
    if (!flasherDrive || !flasherUf2) return;
    $("flasher-error").textContent = "";
    $("btn-flasher-write").disabled = true;
    try {
      await writeUf2ToDrive({
        dirHandle: flasherDrive.dirHandle,
        chip: flasherDrive.chip,
        arrayBuffer: flasherUf2.arrayBuffer,
        filename: flasherUf2.name,
        onLog: logFlasher,
      });
      $("flasher-step-3").classList.add("is-done");
      deps.setConnStatus("Firmware update written! Click Connect over USB… once your HaliKey finishes rebooting.");
    } catch (err: any) {
      $("flasher-error").textContent = err?.message || "Write failed.";
    } finally {
      updateFlasherButtons();
    }
  });

  return { open };
}
