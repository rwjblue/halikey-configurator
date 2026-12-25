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
  let flasherUf2: any = null;
  let isFlashing = false;

  function logFlasher(line: string) {
    const el = $("flasher-log");
    const ts = new Date().toLocaleTimeString();
    el.textContent += `[${ts}] ${line}\n`;
    el.scrollTop = el.scrollHeight;
  }

  function getCurrentUf2Url(): string {
    return deps.getActiveReleaseEntry()?.schema?.artifacts?.uf2 || DEFAULT_UF2_URL;
  }

  function getFilenameFromUrl(url: string): string {
    try {
      return new URL(url).pathname.split("/").pop() || "firmware-current.uf2";
    } catch {
      return "firmware-current.uf2";
    }
  }

  function syncDirectLinks(url: string) {
    const filename = getFilenameFromUrl(url);
    for (const id of ["link-flasher-direct-uf2", "btn-flasher-download"]) {
      const link = $(id) as HTMLAnchorElement | null;
      if (!link) continue;
      link.href = url;
      link.download = filename;
    }
    const direct = $("link-flasher-direct-uf2") as HTMLAnchorElement | null;
    if (direct) direct.textContent = `Download ${filename}`;
  }

  function setUf2Badge(text: string, className: string) {
    $("flasher-uf2-badge").textContent = text;
    $("flasher-uf2-badge").className = className;
  }

  function formatUf2Badge(uf2: any): string {
    const sizeKb = (uf2.arrayBuffer.byteLength / 1024).toFixed(0);
    return uf2.sha256Verified
      ? `${uf2.name} (${sizeKb} KiB · SHA-256 ✓)`
      : `${uf2.name} (${sizeKb} KiB)`;
  }

  function updateFlasherButtons() {
    const supported = isFlasherSupported();
    const btn = $("btn-flasher-pick-and-flash");
    if (!btn) return;
    if (isFlashing) {
      btn.disabled = true;
      btn.textContent = "Flashing…";
    } else if (!flasherUf2) {
      btn.disabled = true;
      btn.textContent = "Loading firmware…";
    } else {
      btn.disabled = !supported;
      btn.textContent = "Pick RPI-RP2 / RP2350 & Flash…";
    }
  }

  async function loadLatestUf2() {
    $("flasher-error").textContent = "";
    const uf2Url = getCurrentUf2Url();
    syncDirectLinks(uf2Url);
    setUf2Badge("Fetching…", "badge");
    updateFlasherButtons();
    try {
      const expectedSha256 = uf2Url === DEFAULT_UF2_URL
        ? (deps.releaseRegistry?.getCurrentManifest?.()?.sha256 || null)
        : null;
      flasherUf2 = await fetchUf2Binary(uf2Url, { onLog: logFlasher, expectedSha256 });
      setUf2Badge(formatUf2Badge(flasherUf2), "badge badge-accent");
    } catch (err: any) {
      flasherUf2 = null;
      setUf2Badge("Fetch failed", "badge");
      $("flasher-error").textContent = err?.message || "Could not verify latest UF2 automatically. You can still use the direct download link or load a local .uf2 file.";
    }
    updateFlasherButtons();
  }

  function open() {
    const transport = deps.getTransport();
    isFlashing = false;
    $("flasher-log").textContent = "";
    $("flasher-error").textContent = "";
    $("flasher-step-1").classList.remove("is-done");
    $("flasher-step-2").classList.remove("is-done");
    $("flasher-bootsel-badge").textContent = transport?.kind === "webserial" ? `Connected (${transport.label})` : "Pick port";
    $("flasher-bootsel-badge").className = "badge";
    const latest = deps.releaseRegistry?.getLatestVersion?.() || "2026-12-21.0";
    $("flasher-subtitle").innerHTML = `Latest unified firmware: <code>${latest}</code> — one <code>.uf2</code> works on HaliKey MIDI, MIDI+, and Pro.`;

    syncDirectLinks(getCurrentUf2Url());

    const supported = isFlasherSupported();
    $("flasher-step-2-title").innerHTML = supported
      ? "2. Pick Bootloader Drive &amp; Flash Firmware (<code>.uf2</code>)"
      : "2. Download &amp; Copy Firmware (<code>.uf2</code>)";
    $("flasher-fs-unsupported").hidden = supported;
    $("flasher-fs-supported").hidden = !supported;
    if (!supported) {
      logFlasher("Direct drive picker (showDirectoryPicker) is disabled in this browser. Use the direct download link in Step 2 (or Right-click → Save Link As… straight onto RPI-RP2 / RP2350).");
    }

    $("dialog-firmware-flasher").showModal();
    if (!flasherUf2) {
      loadLatestUf2();
    } else {
      setUf2Badge(formatUf2Badge(flasherUf2), "badge badge-accent");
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

  $("btn-flasher-pick-and-flash").addEventListener("click", async () => {
    if (!flasherUf2 || isFlashing) return;
    $("flasher-error").textContent = "";
    isFlashing = true;
    updateFlasherButtons();
    try {
      logFlasher("Opening folder picker — select the root of RPI-RP2 or RP2350…");
      const picked = await pickBootloaderDrive({ onLog: logFlasher });
      if (!picked.verified) {
        $("flasher-error").textContent = "Selected folder does not contain INFO_UF2.TXT. Pick the root of the RPI-RP2 or RP2350 USB drive.";
        return;
      }
      const label = picked.chip === "rp2350"
        ? "RP2350 (HaliKey Pro)"
        : picked.chip === "rp2040"
          ? "RPI-RP2 (HaliKey MIDI)"
          : "Bootloader drive";
      setUf2Badge(`Flashing ${label}…`, "badge");
      await writeUf2ToDrive({
        dirHandle: picked.dirHandle,
        chip: picked.chip,
        arrayBuffer: flasherUf2.arrayBuffer,
        filename: flasherUf2.name,
        onLog: logFlasher,
      });
      setUf2Badge(`Flashed ${label} ✓`, "badge badge-accent");
      $("flasher-step-2").classList.add("is-done");
      deps.setConnStatus("Firmware update written! Click Connect over USB… once your HaliKey finishes rebooting.");
    } catch (err: any) {
      if (err?.name === "AbortError") {
        logFlasher("Drive picker cancelled.");
      } else {
        const msg = err?.message || String(err) || "Firmware write failed.";
        logFlasher(`Flash error (${err?.name || "Error"}): ${msg}`);
        $("flasher-error").textContent = `${msg} You can also click "Download .uf2" (or Right-click → Save Link As…) to save straight onto RPI-RP2 / RP2350.`;
        if (flasherUf2) setUf2Badge(formatUf2Badge(flasherUf2), "badge badge-accent");
      }
    } finally {
      isFlashing = false;
      updateFlasherButtons();
    }
  });

  function onDirectDownloadClick() {
    const filename = getFilenameFromUrl(getCurrentUf2Url());
    $("flasher-step-2").classList.add("is-done");
    logFlasher(`Downloading ${filename} — copy it onto the RPI-RP2 or RP2350 drive in Finder/Explorer (or use Right-click → Save Link As… to save directly onto the drive).`);
    deps.setConnStatus(`Downloading ${filename}. Copy it onto your RPI-RP2 / RP2350 drive; your HaliKey will flash and reboot automatically.`);
  }

  $("link-flasher-direct-uf2").addEventListener("click", onDirectDownloadClick);
  $("btn-flasher-download").addEventListener("click", onDirectDownloadClick);

  $("btn-flasher-local-uf2").addEventListener("click", () => $("file-flasher-uf2").click());
  $("file-flasher-uf2").addEventListener("change", async (e: any) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    $("flasher-error").textContent = "";
    try {
      const buf = await file.arrayBuffer();
      const check = validateUf2ForChip(buf, null);
      if (!check.ok) throw new Error(check.error);
      flasherUf2 = { arrayBuffer: buf, name: file.name, families: check.families, sha256Verified: false };
      setUf2Badge(`${file.name} (${(buf.byteLength / 1024).toFixed(0)} KiB · local)`, "badge badge-accent");
      logFlasher(`Loaded local UF2: ${file.name} (${(buf.byteLength / 1024).toFixed(1)} KiB).`);
    } catch (err: any) {
      $("flasher-error").textContent = err?.message || "Invalid UF2 file.";
    }
    updateFlasherButtons();
  });

  return { open };
}
