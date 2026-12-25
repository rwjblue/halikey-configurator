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
import { USB_VID } from "../model.ts";
import { getAuthorizedHaliKeyPorts, isWebSerialSupported } from "../transport.ts";

const $ = (id: string) => document.getElementById(id) as any;

export interface ReconnectAfterFlashResult {
  ok: boolean;
  deviceModel?: string;
  deviceName?: string;
  showInfo?: any;
  label?: string;
  error?: string;
}

export interface FlasherModalDeps {
  getTransport: () => any;
  getDeviceShowInfo: () => any;
  getActiveReleaseEntry: () => any;
  releaseRegistry: any;
  getShowAllPorts: () => boolean;
  setConnStatus: (msg: string, err?: string) => void;
  reconnectAfterFlash?: (port?: any) => Promise<ReconnectAfterFlashResult>;
}

export function initFlasherModal(deps: FlasherModalDeps) {
  let flasherUf2: any = null;
  let flasherUf2SourceUrl: string | null = null;
  let isFlashing = false;
  let awaitingReboot = false;
  let sawDisconnect = false;
  let reconnecting = false;
  let verifiedOnReconnect = false;
  let priorFirmware: string | null = null;
  let priorDeviceId: string | null = null;
  let priorWasLegacy = false;
  let targetVersion: string | null = null;
  let serialConnectHandler: ((ev: any) => void) | null = null;
  let serialDisconnectHandler: ((ev: any) => void) | null = null;
  let pollTimer: any = null;
  let settleTimer: any = null;

  function logFlasher(line: string) {
    const el = $("flasher-log");
    const ts = new Date().toLocaleTimeString();
    el.textContent += `[${ts}] ${line}\n`;
    el.scrollTop = el.scrollHeight;
  }

  function setStatusBanner(
    state: "hidden" | "waiting" | "reconnecting" | "success" | "warn",
    title = "",
    detail = "",
  ) {
    const banner = $("flasher-status-banner");
    if (!banner) return;
    if (state === "hidden") {
      banner.hidden = true;
      banner.className = "flasher-status-banner";
      return;
    }
    banner.hidden = false;
    banner.className = "flasher-status-banner" +
      (state === "success" ? " is-success" : state === "warn" ? " is-warn" : "");
    $("flasher-status-title").textContent = title;
    $("flasher-status-detail").textContent = detail;
    const reconnectBtn = $("btn-flasher-reconnect-now");
    const doneBtn = $("btn-flasher-done");
    if (reconnectBtn) {
      reconnectBtn.hidden = state === "success" || state === "reconnecting" || !isWebSerialSupported();
      reconnectBtn.disabled = state === "reconnecting";
    }
    if (doneBtn) {
      doneBtn.hidden = state !== "success";
    }
  }

  function stopRebootWatcher() {
    awaitingReboot = false;
    sawDisconnect = false;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (isWebSerialSupported()) {
      if (serialConnectHandler) {
        navigator.serial.removeEventListener?.("connect", serialConnectHandler);
        serialConnectHandler = null;
      }
      if (serialDisconnectHandler) {
        navigator.serial.removeEventListener?.("disconnect", serialDisconnectHandler);
        serialDisconnectHandler = null;
      }
    }
  }

  function isLikelyHaliKeyPort(port: any): boolean {
    if (!port) return false;
    if (deps.getShowAllPorts()) return true;
    const info = port.getInfo ? port.getInfo() : {};
    return info.usbVendorId === USB_VID;
  }

  async function attemptReconnect(port: any = null, { auto = false } = {}) {
    if (reconnecting || !deps.reconnectAfterFlash) return;
    reconnecting = true;
    stopRebootWatcher();
    $("flasher-error").textContent = "";
    setStatusBanner(
      "reconnecting",
      "HaliKey restarted — reconnecting and checking firmware…",
      auto
        ? "Detected your HaliKey back on USB. Reading /show to verify the new firmware version…"
        : "Connecting over USB Serial and reading /show…",
    );
    logFlasher(auto
      ? "Detected HaliKey back on USB serial — reconnecting to verify firmware…"
      : "Reconnecting to HaliKey over USB serial…");

    let res = await deps.reconnectAfterFlash(port);
    // TinyUSB CDC can still be settling right after boot; retry once on auto-reconnect
    if (!res?.ok && auto && port) {
      logFlasher(`Initial reconnect not ready yet (${res?.error || "retrying"}) — retrying in 900 ms…`);
      await new Promise((r) => setTimeout(r, 900));
      if (!$("dialog-firmware-flasher").open) {
        reconnecting = false;
        return;
      }
      res = await deps.reconnectAfterFlash(port);
    }
    reconnecting = false;

    if (!$("dialog-firmware-flasher").open) return;

    if (!res?.ok) {
      const msg = res?.error || "Could not reconnect automatically.";
      logFlasher(`Auto-reconnect did not finish: ${msg}`);
      setStatusBanner(
        "warn",
        "HaliKey restarted, but auto-reconnect couldn't open the port",
        `${msg} Click "Already rebooted? Reconnect…" to select the port manually.`,
      );
      return;
    }

    const show = res.showInfo || {};
    const fwLabel = show.legacyFirmware
      ? "Original HaliKey MIDI firmware"
      : (show.firmware || "unified firmware");
    const deviceLabel = res.deviceName || "HaliKey";
    const stillLegacy = Boolean(show.legacyFirmware && priorWasLegacy);
    const idMismatch = Boolean(priorDeviceId && show.deviceId && show.deviceId !== priorDeviceId);

    if (idMismatch) {
      logFlasher(`Reconnected to a different unit (${show.deviceId}, expected ${priorDeviceId}).`);
      setStatusBanner(
        "warn",
        `Connected to a different HaliKey (${show.deviceId})`,
        `Expected unit ${priorDeviceId}. Confirm the right HaliKey finished flashing, or reconnect to ${priorDeviceId}.`,
      );
      return;
    }

    if (stillLegacy) {
      logFlasher(`Reconnected to ${deviceLabel}, still running Original HaliKey MIDI firmware.`);
      setStatusBanner(
        "warn",
        `Reconnected to ${deviceLabel} — still on Original MIDI firmware`,
        "It looks like the board restarted without flashing the new .uf2 yet. Try Step 1 and Step 2 again.",
      );
      return;
    }

    const expectedNotMatched = Boolean(
      targetVersion &&
      show.firmware &&
      priorFirmware &&
      priorFirmware !== targetVersion &&
      show.firmware === priorFirmware,
    );
    if (expectedNotMatched) {
      logFlasher(`Reconnected to ${deviceLabel}, still running ${show.firmware} (target was ${targetVersion}).`);
      setStatusBanner(
        "warn",
        `Reconnected to ${deviceLabel} — still on ${show.firmware}`,
        `Expected ${targetVersion}. It looks like the board restarted without flashing the new .uf2 yet.`,
      );
      return;
    }

    verifiedOnReconnect = true;
    $("flasher-step-1").classList.add("is-done");
    $("flasher-step-2").classList.add("is-done");
    setUf2Badge(`${deviceLabel} · ${fwLabel} ✓`, "badge badge-accent");
    logFlasher(`Connected to ${deviceLabel} running ${fwLabel} — firmware verified!`);
    const sameVersion = Boolean(priorFirmware && show.firmware && priorFirmware === show.firmware);
    const upgradedNote = priorFirmware && show.firmware && priorFirmware !== show.firmware
      ? `Upgraded from ${priorFirmware} to ${show.firmware}. `
      : "";
    setStatusBanner(
      "success",
      sameVersion
        ? `Reconnected! ${deviceLabel} is online (${fwLabel})`
        : `Firmware updated! ${deviceLabel} is online (${fwLabel})`,
      `${upgradedNote}Your settings have been loaded into the configurator.`,
    );
    deps.setConnStatus(`Connected to ${res.label || deviceLabel} (${fwLabel}).`);
  }

  function scheduleAutoReconnect(port: any) {
    if (!awaitingReboot || reconnecting || settleTimer) return;
    setStatusBanner(
      "reconnecting",
      "HaliKey restarted — waiting for USB serial to settle…",
      "Detected your HaliKey back on USB. Reconnecting in a moment to verify the new firmware…",
    );
    logFlasher("USB serial reappeared — waiting 750 ms for firmware startup before reconnecting…");
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if ($("dialog-firmware-flasher").open) {
        attemptReconnect(port, { auto: true });
      }
    }, 750);
  }

  function startRebootWatcher(reason: "bootsel" | "manual-download" | "write") {
    if (reconnecting) return;
    if (!isWebSerialSupported()) {
      setStatusBanner(
        "waiting",
        "Copy the .uf2 onto RPI-RP2 / RP2350 to flash",
        "Your HaliKey will flash and reboot automatically once the .uf2 finishes copying.",
      );
      return;
    }

    const detail = reason === "manual-download"
      ? "Once you copy firmware-current.uf2 onto RPI-RP2 / RP2350, your HaliKey will reboot and we'll detect & reconnect automatically."
      : reason === "write"
        ? "Waiting for your HaliKey to finish rebooting back onto USB serial…"
        : "Keep this window open while you copy the .uf2 — we'll detect your HaliKey automatically when it restarts.";
    setStatusBanner("waiting", "Waiting for your HaliKey to finish flashing and restart…", detail);

    if (awaitingReboot) return;
    awaitingReboot = true;

    // If no authorized HaliKey port is currently attached, the board is already in BOOTSEL mode
    getAuthorizedHaliKeyPorts().then((ports) => {
      if (!awaitingReboot) return;
      if (ports.length === 0) {
        sawDisconnect = true;
        if ($("flasher-step-1").classList.contains("is-done")) {
          $("flasher-bootsel-badge").textContent = "In BOOTSEL mode ✓";
        }
      }
    });

    serialDisconnectHandler = () => {
      if (!awaitingReboot) return;
      sawDisconnect = true;
      $("flasher-bootsel-badge").textContent = "In BOOTSEL mode ✓";
      $("flasher-bootsel-badge").className = "badge badge-accent";
      $("flasher-step-1").classList.add("is-done");
    };
    serialConnectHandler = (ev: any) => {
      if (!awaitingReboot) return;
      const port = ev?.target || null;
      if (port && isLikelyHaliKeyPort(port)) {
        scheduleAutoReconnect(port);
      }
    };
    navigator.serial.addEventListener?.("disconnect", serialDisconnectHandler);
    navigator.serial.addEventListener?.("connect", serialConnectHandler);

    // Fallback poll in case the browser misses a connect event after USB reset
    pollTimer = setInterval(async () => {
      if (!awaitingReboot || reconnecting || settleTimer) return;
      const ports = await getAuthorizedHaliKeyPorts();
      if (ports.length === 0) {
        if (!sawDisconnect) {
          sawDisconnect = true;
          if ($("flasher-step-1").classList.contains("is-done")) {
            $("flasher-bootsel-badge").textContent = "In BOOTSEL mode ✓";
          }
        }
      } else if (sawDisconnect && ports.length > 0) {
        scheduleAutoReconnect(ports[0]);
      }
    }, 1500);
  }

  function getCurrentUf2Url(): string {
    return deps.releaseRegistry?.getDefaultUf2Url?.() || DEFAULT_UF2_URL;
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
      const expectedSha256 = deps.releaseRegistry?.getCurrentManifest?.()?.sha256 || null;
      const manifestUrl = deps.releaseRegistry?.flasherBaseUrl
        ? `${deps.releaseRegistry.flasherBaseUrl}/current.json`
        : undefined;
      flasherUf2 = await fetchUf2Binary(uf2Url, {
        onLog: logFlasher,
        expectedSha256,
        ...(manifestUrl ? { currentManifestUrl: manifestUrl } : {}),
      });
      flasherUf2SourceUrl = uf2Url;
      setUf2Badge(formatUf2Badge(flasherUf2), "badge badge-accent");
    } catch (err: any) {
      flasherUf2 = null;
      flasherUf2SourceUrl = null;
      setUf2Badge("Fetch failed", "badge");
      $("flasher-error").textContent = err?.message || "Could not verify latest UF2 automatically. You can still use the direct download link or load a local .uf2 file.";
    }
    updateFlasherButtons();
  }

  function open() {
    const transport = deps.getTransport();
    const currentShow = deps.getDeviceShowInfo();
    stopRebootWatcher();
    isFlashing = false;
    reconnecting = false;
    verifiedOnReconnect = false;
    priorFirmware = currentShow?.firmware || null;
    priorDeviceId = currentShow?.deviceId || null;
    priorWasLegacy = Boolean(currentShow?.legacyFirmware);
    $("flasher-log").textContent = "";
    $("flasher-error").textContent = "";
    $("flasher-step-1").classList.remove("is-done");
    $("flasher-step-2").classList.remove("is-done");
    $("flasher-bootsel-badge").textContent = transport?.kind === "webserial" ? `Connected (${transport.label})` : "Pick port";
    $("flasher-bootsel-badge").className = "badge";
    setStatusBanner("hidden");

    const latest = deps.releaseRegistry?.getLatestVersion?.() || "2026-12-21.0";
    targetVersion = latest;
    const subtitleEl = $("flasher-subtitle");
    subtitleEl.textContent = "";
    const verCode = document.createElement("code");
    verCode.textContent = String(latest);
    const uf2Code = document.createElement("code");
    uf2Code.textContent = ".uf2";
    subtitleEl.append(
      document.createTextNode("Latest unified firmware: "),
      verCode,
      document.createTextNode(" — one "),
      uf2Code,
      document.createTextNode(" works on HaliKey MIDI, MIDI+, and Pro."),
    );

    const targetUrl = getCurrentUf2Url();
    syncDirectLinks(targetUrl);

    const supported = isFlasherSupported();
    const step2Title = $("flasher-step-2-title");
    step2Title.textContent = "";
    const step2Code = document.createElement("code");
    step2Code.textContent = ".uf2";
    step2Title.append(
      document.createTextNode(supported ? "2. Pick Bootloader Drive & Flash Firmware (" : "2. Download & Copy Firmware ("),
      step2Code,
      document.createTextNode(")"),
    );
    $("flasher-fs-unsupported").hidden = supported;
    $("flasher-fs-supported").hidden = !supported;
    if (!supported) {
      logFlasher("Direct drive picker (showDirectoryPicker) is disabled in this browser. Use the direct download link in Step 2 (or Right-click → Save Link As… straight onto RPI-RP2 / RP2350).");
    }

    $("dialog-firmware-flasher").showModal();
    if (!flasherUf2 || flasherUf2SourceUrl !== targetUrl) {
      flasherUf2 = null;
      flasherUf2SourceUrl = null;
      loadLatestUf2();
    } else {
      setUf2Badge(formatUf2Badge(flasherUf2), "badge badge-accent");
      updateFlasherButtons();
    }
  }

  $("dialog-firmware-flasher").addEventListener("cancel", (e: Event) => {
    if (isFlashing) e.preventDefault();
  });
  $("dialog-firmware-flasher").addEventListener("close", stopRebootWatcher);
  $("btn-intro-flasher").addEventListener("click", open);
  $("btn-open-flasher").addEventListener("click", open);
  $("btn-flasher-close").addEventListener("click", () => {
    if (!isFlashing) $("dialog-firmware-flasher").close();
  });
  $("btn-flasher-done").addEventListener("click", () => $("dialog-firmware-flasher").close());
  $("btn-flasher-refetch").addEventListener("click", loadLatestUf2);
  $("btn-flasher-reconnect-now").addEventListener("click", async () => {
    const isRetryAfterWarn = $("flasher-status-banner").classList.contains("is-warn");
    const ports = isRetryAfterWarn ? [] : await getAuthorizedHaliKeyPorts();
    await attemptReconnect(ports[0] || null, { auto: false });
  });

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
      $("flasher-bootsel-badge").textContent = "In BOOTSEL mode ✓";
      $("flasher-bootsel-badge").className = "badge badge-accent";
      $("flasher-step-1").classList.add("is-done");
      startRebootWatcher("bootsel");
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
      startRebootWatcher("write");
      const writeRes = await writeUf2ToDrive({
        dirHandle: picked.dirHandle,
        chip: picked.chip,
        arrayBuffer: flasherUf2.arrayBuffer,
        filename: flasherUf2.name,
        onLog: logFlasher,
      });
      if (!verifiedOnReconnect) {
        if (writeRes.confirmedReboot) {
          setUf2Badge(`Written to ${label} ✓`, "badge badge-accent");
          $("flasher-step-2").classList.add("is-done");
          deps.setConnStatus("Firmware update written! Reconnecting once your HaliKey finishes rebooting…");
        } else {
          setUf2Badge(`Sent to ${label} (unconfirmed)`, "badge");
          setStatusBanner(
            "warn",
            "UF2 transferred, but reboot was not detected yet",
            "If RPI-RP2 / RP2350 unmounted and the LED flashed R→G→B, click Reconnect… below to verify the new firmware.",
          );
        }
      }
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
    startRebootWatcher("manual-download");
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
      flasherUf2SourceUrl = "__local__";
      targetVersion = null;
      setUf2Badge(`${file.name} (${(buf.byteLength / 1024).toFixed(0)} KiB · local)`, "badge badge-accent");
      logFlasher(`Loaded local UF2: ${file.name} (${(buf.byteLength / 1024).toFixed(1)} KiB).`);
    } catch (err: any) {
      $("flasher-error").textContent = err?.message || "Invalid UF2 file.";
    }
    updateFlasherButtons();
  });

  return { open };
}
