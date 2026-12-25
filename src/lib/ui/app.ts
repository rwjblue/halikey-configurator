/**
 * Application entry point for the HaliKey Web Configurator & Simulator
 * (HaliKey Pro · HaliKey MIDI+ · HaliKey MIDI · HaliKey Serial + Versioned Firmware Release Tree).
 *
 * Route behavior:
 *   - `/` (no `?device=` param, unconnected): clean, model-agnostic Start / Launchpad screen
 *   - `/?device=pro|midi-plus|midi|serial` (plus optional `?release=`, `?action=flash`,
 *     `?view=simulator` or `#simulator`): jumps straight into that model's workspace or simulator
 */

import { DEFAULT_FIRMWARE_VERSION, getDeviceProfile, resolveUrlParams } from "../model.ts";
import { BUNDLED_RELEASES, ReleaseRegistry } from "../release_registry.ts";
import { isOfficialHostname } from "../site_config.ts";
import { VirtualHaliKeyPro } from "../sim/virtual_device.ts";
import { HaliKeyAudioEngine } from "../sim/audio_engine.ts";
import { initConfigurator } from "./configurator.ts";
import { initSimulator } from "./simulator.ts";

const $ = (id: string) => document.getElementById(id) as any;

// Optional branding & release-tree override (mirroring SmittyHalibut/RPI_Uploader branding.js),
// plus automatic official mode when built under Halibut-Electronics or hosted on *.halibut.com / halibut-electronics.github.io.
const branding = globalThis.HALIKEY_CONFIG_BRANDING || {};
if (branding.repoUrl) {
  for (const id of ["header-repo-link", "intro-repo-link", "footer-repo-link"]) {
    const el = $(id);
    if (el) el.href = branding.repoUrl;
  }
}
const isOfficial =
  branding.official === true ||
  (branding.official !== false && (
    document.documentElement.getAttribute("data-official") === "1" ||
    isOfficialHostname(window.location.hostname)
  ));
if (isOfficial) {
  document.documentElement.setAttribute("data-official", "1");
  $("unofficial-badge").hidden = true;
  $("unofficial-banner").hidden = true;
  $("brand-subtitle").textContent = branding.subtitle || "Halibut Electronics · Configurator & Simulator";
  document.title = branding.title || "HaliKey Configurator & Simulator (Pro · MIDI · Serial) — Halibut Electronics";
  $("footer-brand").innerHTML = "<strong>Halibut Electronics</strong> · HaliKey Web Configurator &amp; Simulator (Pro · MIDI · Serial)";
} else {
  const DISMISS_KEY = "halikey-unofficial-banner-dismissed";
  let bannerDismissed = false;
  try { bannerDismissed = localStorage.getItem(DISMISS_KEY) === "1"; } catch {}
  if (bannerDismissed) {
    $("unofficial-banner").hidden = true;
  }
  $("btn-dismiss-unofficial")?.addEventListener("click", () => {
    $("unofficial-banner").hidden = true;
    document.documentElement.setAttribute("data-banner-dismissed", "1");
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch {}
  });
}

// Resolve initial device, view, release, action, and optional releaseBaseUrl from URL
const initialParams = resolveUrlParams(window.location.search);

const effectiveReleaseBaseUrl = initialParams.releaseBaseUrl || branding.releaseBaseUrl || null;
const releaseRegistry = new ReleaseRegistry({
  ...(effectiveReleaseBaseUrl ? { releaseBaseUrl: effectiveReleaseBaseUrl } : {}),
  ...(branding.flasherBaseUrl ? { flasherBaseUrl: branding.flasherBaseUrl } : {}),
});

let activeDeviceModel = initialParams.device;
let simDeviceModel = initialParams.device;
let hasSelectedDevice = initialParams.hasExplicitDevice;
let currentView = initialParams.view || (window.location.hash === "#simulator"
  ? "simulator"
  : (initialParams.hasExplicitDevice ? "configurator" : "launchpad"));

let activeReleaseEntry = {
  requestedVersion: DEFAULT_FIRMWARE_VERSION,
  resolvedVersion: DEFAULT_FIRMWARE_VERSION,
  source: "bundled",
  url: null,
  schema: BUNDLED_RELEASES[DEFAULT_FIRMWARE_VERSION],
  updateAvailable: false,
  latestVersion: DEFAULT_FIRMWARE_VERSION,
};
let deviceLocked = false;
let connectionKind = "offline"; // "offline" | "virtual" | "webserial"
let connectionState = {
  connected: false,
  kind: "offline",
  label: "Offline",
  deviceId: null as string | null,
  firmware: null as string | null,
  isLegacy: false,
  busy: false,
};

function syncUrl({ push = false } = {}) {
  if (!history.replaceState) return;
  const url = new URL(window.location.href);
  url.searchParams.delete("model");
  url.searchParams.delete("view");
  url.searchParams.delete("action");

  if (currentView === "launchpad") {
    url.searchParams.delete("device");
    url.searchParams.delete("release");
    url.hash = "";
  } else if (currentView === "simulator" && !hasSelectedDevice) {
    url.searchParams.delete("device");
    url.searchParams.delete("release");
    url.hash = "#simulator";
  } else {
    url.searchParams.set("device", currentView === "simulator" ? simDeviceModel : activeDeviceModel);
    url.hash = currentView === "simulator" ? "#simulator" : "#configurator";
  }

  const next = `${url.pathname}${url.search}${url.hash}`;
  const state = { view: currentView, device: activeDeviceModel, hasSelectedDevice };
  if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    history.replaceState(state, "", next);
    return;
  }
  if (push && history.pushState) history.pushState(state, "", next);
  else history.replaceState(state, "", next);
}

// Shared simulator & audio instances
const virtualDevice = new VirtualHaliKeyPro({
  now: performance.now(),
  deviceId: "7K3Q",
  deviceModel: activeDeviceModel === "serial" ? "midi" : activeDeviceModel,
  firmwareVersion: DEFAULT_FIRMWARE_VERSION,
});
virtualDevice.execCommand("/msg 1 cq cq de n6mts n6mts k", performance.now());
virtualDevice.saveNow(performance.now());

const audioEngine = new HaliKeyAudioEngine();

// Theme handling (Light / System / Dark icon switch)
const THEME_KEY = "halikey-pro-theme";
const themeButtons = [...document.querySelectorAll<HTMLButtonElement>(".theme-opt[data-theme-choice]")];
function applyTheme(theme) {
  const mode = theme === "light" || theme === "dark" ? theme : "auto";
  const root = document.documentElement;
  if (mode === "light" || mode === "dark") {
    root.setAttribute("data-theme", mode);
    try { localStorage.setItem(THEME_KEY, mode); } catch {}
  } else {
    root.removeAttribute("data-theme");
    try { localStorage.removeItem(THEME_KEY); } catch {}
  }
  for (const btn of themeButtons) {
    const active = btn.dataset.themeChoice === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
}
let initialTheme = "auto";
try { initialTheme = localStorage.getItem(THEME_KEY) || "auto"; } catch {}
applyTheme(initialTheme);
for (const btn of themeButtons) {
  btn.addEventListener("click", () => applyTheme(btn.dataset.themeChoice));
}

// View switching (Launchpad vs. Configurator Workspace vs. Simulator)
function switchView(view, { updateUrl = true, push = false, syncSimDevice = null }: { updateUrl?: boolean; push?: boolean; syncSimDevice?: string | null } = {}) {
  const nextView = view === "simulator"
    ? "simulator"
    : (view === "launchpad" && !deviceLocked ? "launchpad" : "configurator");
  currentView = nextView;
  if (syncSimDevice) {
    simDeviceModel = getDeviceProfile(syncSimDevice).id;
    hasSelectedDevice = true;
    renderDeviceBar();
    simulator?.refreshDevice?.();
  }
  if (nextView === "launchpad" && !deviceLocked) {
    hasSelectedDevice = false;
  }

  $("view-launchpad").hidden = nextView !== "launchpad";
  $("view-configurator").hidden = nextView !== "configurator";
  $("view-simulator").hidden = nextView !== "simulator";
  document.documentElement.removeAttribute("data-initial-view");

  const isSim = nextView === "simulator";
  $("tab-configurator").classList.toggle("active", !isSim);
  $("tab-configurator").setAttribute("aria-pressed", String(!isSim));
  $("tab-simulator").classList.toggle("active", isSim);
  $("tab-simulator").setAttribute("aria-pressed", String(isSim));

  // Simulator view lifecycle (pause rAF + release keys on exit; resume + sync on enter)
  simulator?.setActive?.(isSim);

  // Sticky save bar only applies inside configurator workspace
  if (nextView !== "configurator") {
    $("sticky-save-bar").hidden = true;
  } else {
    configurator?.refreshStickyBar?.();
  }

  renderConnectionBanner();
  if (updateUrl) syncUrl({ push });
  window.scrollTo({ top: 0, behavior: "instant" });
}

// Top nav tabs & Brand home button
$("tab-configurator").addEventListener("click", () => {
  if (currentView === "simulator") {
    switchView(deviceLocked || hasSelectedDevice ? "configurator" : "launchpad", { push: true });
  } else if (currentView === "configurator" && !deviceLocked) {
    // Already in configurator — stay put (user can click ← All Models or brand logo for Start Screen)
  }
});
$("tab-simulator").addEventListener("click", () => switchView("simulator", { push: true }));
$("intro-open-sim").addEventListener("click", () => switchView("simulator", { push: true }));
$("btn-serial-open-sim").addEventListener("click", () => switchView("simulator", { push: true }));
$("btn-launch-simulator").addEventListener("click", () => switchView("simulator", { push: true }));

$("btn-brand-home").addEventListener("click", () => {
  if (deviceLocked) {
    switchView("configurator");
  } else {
    switchView("launchpad", { push: true });
  }
});
$("btn-back-launchpad").addEventListener("click", () => {
  if (!deviceLocked) switchView("launchpad", { push: true });
});

// Workspace & Simulator model chips + release selector
const configDevicePills = [...document.querySelectorAll<HTMLButtonElement>("#workspace-model-chips .model-chip[data-device-choice]")];
const simDevicePills = [...document.querySelectorAll<HTMLButtonElement>("#sim-workbench .model-chip[data-device-choice]")];
const releaseSelect = $("select-firmware-release");
const releaseBadge = $("release-source-badge");

function populateReleaseSelect(releases) {
  const prev = activeReleaseEntry?.requestedVersion || DEFAULT_FIRMWARE_VERSION;
  releaseSelect.textContent = "";
  for (const r of releases) {
    const opt = document.createElement("option");
    opt.value = r.version;
    opt.textContent = r.label || r.version;
    releaseSelect.append(opt);
  }
  ensureReleaseOption(prev);
  releaseSelect.value = prev;
}

function ensureReleaseOption(version, label = null) {
  if (!version) return;
  const exists = [...releaseSelect.options].some((o) => o.value === version);
  if (!exists) {
    const opt = document.createElement("option");
    opt.value = version;
    opt.textContent = label || `${version} (detected on device)`;
    releaseSelect.prepend(opt);
  }
}

function renderConnectionBanner() {
  const banner = $("connection-banner");
  const pill = $("header-connection-pill");
  if (!banner || !pill) return;

  const { connected, kind, label, deviceId, firmware, isLegacy, busy } = connectionState;
  const profile = getDeviceProfile(activeDeviceModel);
  const stateAttr = connected ? (kind === "webserial" ? "usb" : "virtual") : "offline";

  pill.dataset.state = stateAttr;
  banner.dataset.state = stateAttr;
  banner.hidden = !connected;

  if (!connected) {
    pill.textContent = "Offline";
    pill.title = "No HaliKey connected — click to connect over USB";
  } else if (kind === "virtual") {
    pill.textContent = `Practice · ${profile.shortName}`;
    pill.title = "Practice Mode active (simulated HaliKey) — click to jump to connection controls";
    $("conn-banner-label").textContent = `Practice Mode · Simulated ${profile.name}`;
    $("conn-banner-meta").textContent = currentView === "simulator"
      ? "Changes in Configurator stay in your browser."
      : "Editing simulated hardware — nothing is sent over USB.";
    $("btn-banner-disconnect").textContent = "Exit Practice";
    $("btn-banner-save").hidden = true;
  } else {
    const shortTag = deviceId ? `${profile.shortName}-${deviceId}` : profile.shortName;
    pill.textContent = `USB · ${shortTag}`;
    pill.title = `Connected: ${label} — click to jump to connection controls`;
    $("conn-banner-label").textContent = `Connected over USB · ${label}`;
    const fwNote = firmware ? `fw ${firmware}` : "";
    const simHint = currentView === "simulator"
      ? "Simulator switches models freely while USB stays connected"
      : "";
    $("conn-banner-meta").textContent = [fwNote, simHint].filter(Boolean).join(" · ");
    $("btn-banner-disconnect").textContent = "Disconnect";
    $("btn-banner-save").hidden = isLegacy;
    $("btn-banner-save").disabled = busy;
  }

  $("btn-banner-disconnect").disabled = busy;
  $("btn-banner-open-config").hidden = !connected || currentView === "configurator";

  // Disable Practice Mode button in Simulator while a real USB device is connected
  const simLinkBtn = $("btn-sim-connect-config");
  if (simLinkBtn) {
    const usbActive = connected && kind === "webserial";
    simLinkBtn.disabled = usbActive;
    simLinkBtn.title = usbActive
      ? "Disconnect your USB HaliKey in the top bar first to open Practice Mode"
      : "Connect the Configurator to this simulated HaliKey for Practice Mode";
  }
}

function renderDeviceBar() {
  const profile = getDeviceProfile(activeDeviceModel);
  const isSerial = !profile.hasFirmware;

  for (const pill of configDevicePills) {
    const active = pill.dataset.deviceChoice === activeDeviceModel;
    pill.classList.toggle("active", active);
    pill.setAttribute("aria-pressed", String(active));
    pill.disabled = deviceLocked && !active;
  }

  // Simulator model chips stay freely switchable even while a USB device is connected!
  for (const pill of simDevicePills) {
    const active = pill.dataset.deviceChoice === simDeviceModel;
    pill.classList.toggle("active", active);
    pill.setAttribute("aria-pressed", String(active));
    pill.disabled = false;
  }

  $("btn-back-launchpad").hidden = deviceLocked;
  $("workspace-model-chips").hidden = deviceLocked;
  const lockLbl = $("workspace-usb-lock-label");
  if (deviceLocked) {
    lockLbl.hidden = false;
    lockLbl.textContent = `Configurator locked to connected ${profile.name} (${activeReleaseEntry?.requestedVersion || DEFAULT_FIRMWARE_VERSION})`;
  } else {
    lockLbl.hidden = true;
  }

  $("release-selector-wrap").hidden = isSerial;
  $("btn-workspace-serial-connect").hidden = !isSerial || deviceLocked;
  $("connection-section").hidden = isSerial && !deviceLocked;

  releaseSelect.disabled = deviceLocked || isSerial;

  if (!isSerial && activeReleaseEntry) {
    ensureReleaseOption(activeReleaseEntry.requestedVersion);
    releaseSelect.value = activeReleaseEntry.requestedVersion;
    const src = activeReleaseEntry.source;
    if (activeReleaseEntry.schema?.legacy) {
      releaseBadge.textContent = "Original";
      releaseBadge.className = "badge";
      releaseBadge.title = "Original HaliKey MIDI firmware (pre-2026-12)";
    } else if (src === "remote") {
      releaseBadge.textContent = "Release tree";
      releaseBadge.className = "badge badge-accent";
      releaseBadge.title = `Fetched from ${activeReleaseEntry.url}`;
    } else if (src === "bundled-fallback") {
      releaseBadge.textContent = "Fallback";
      releaseBadge.className = "badge";
      releaseBadge.title = `Using bundled ${activeReleaseEntry.resolvedVersion} schema (remote artifact not found)`;
    } else {
      releaseBadge.textContent = "Bundled";
      releaseBadge.className = "badge";
      releaseBadge.title = `Built-in schema for firmware ${activeReleaseEntry.resolvedVersion}`;
    }
  }
}

const configurator = initConfigurator({
  virtualDevice,
  audioEngine,
  releaseRegistry,
  getActiveDevice: () => activeDeviceModel,
  getActiveRelease: () => activeReleaseEntry,
  getCurrentView: () => currentView,
  onDeviceChange: ({ deviceModel, releaseEntry, locked, enterWorkspace = false }) => {
    const wasLocked = deviceLocked;
    if (deviceModel) {
      activeDeviceModel = getDeviceProfile(deviceModel).id;
      hasSelectedDevice = true;
    }
    if (releaseEntry) activeReleaseEntry = releaseEntry;
    if (typeof locked === "boolean") deviceLocked = locked;
    // Sync simulator to the newly connected/selected model when first connecting or offline
    if (deviceModel && (!wasLocked || !deviceLocked)) {
      simDeviceModel = activeDeviceModel;
    }
    if (simDeviceModel !== "serial") {
      const targetFw = (!deviceLocked || simDeviceModel === activeDeviceModel)
        ? (activeReleaseEntry?.resolvedVersion || DEFAULT_FIRMWARE_VERSION)
        : DEFAULT_FIRMWARE_VERSION;
      if (virtualDevice.deviceModel !== simDeviceModel || virtualDevice.firmwareVersion !== targetFw) {
        virtualDevice.setDeviceModel(simDeviceModel, { firmwareVersion: targetFw, now: performance.now() });
      }
    }
    renderDeviceBar();
    renderConnectionBanner();
    if (enterWorkspace && currentView === "launchpad") {
      switchView("configurator", { push: true });
    } else {
      syncUrl();
    }
    simulator.refreshDevice();
  },
  onSwitchView: (v, opts) => switchView(v, { push: true, ...(opts || {}) }),
  onConnectionChange: (info) => {
    connectionKind = info.connected ? info.kind : "offline";
    connectionState = { ...connectionState, ...info };
    renderConnectionBanner();
    renderDeviceBar();
  },
});

const simulator = initSimulator({
  virtualDevice,
  audioEngine,
  getActiveDevice: () => simDeviceModel,
  getActiveRelease: () => (simDeviceModel === activeDeviceModel ? activeReleaseEntry : null),
  hasSelectedDevice: () => hasSelectedDevice || deviceLocked,
  onSelectDevice: (modelId) => {
    selectSimDeviceModel(modelId, { push: true });
  },
  onMidiDeviceDetected: (modelId) => {
    if (!modelId) return;
    // MIDI and MIDI+ may share the USB MIDI product string "HaliKey MIDI"; preserve an explicit MIDI+ choice.
    if (modelId === "midi" && hasSelectedDevice && simDeviceModel === "midi-plus") return;
    selectSimDeviceModel(modelId, { push: false });
  },
  onLinkConfigurator: () => {
    if (deviceLocked) return;
    hasSelectedDevice = true;
    if (simDeviceModel !== activeDeviceModel) {
      selectDeviceModel(simDeviceModel, { push: false });
    }
    switchView("configurator", { push: true });
    configurator.connectVirtual();
  },
});

async function selectSimDeviceModel(deviceModel, { updateUrl = true, push = false } = {}) {
  if (!deviceLocked) {
    return selectDeviceModel(deviceModel, { updateUrl, push });
  }
  const nextId = getDeviceProfile(deviceModel).id;
  const changed = nextId !== simDeviceModel;
  simDeviceModel = nextId;
  hasSelectedDevice = true;
  if (nextId !== "serial" && (changed || virtualDevice.deviceModel !== nextId)) {
    virtualDevice.setDeviceModel(nextId, { now: performance.now() });
    if (!virtualDevice.config.messages["1"]) {
      virtualDevice.execCommand("/msg 1 cq cq de n6mts n6mts k", performance.now());
      virtualDevice.saveNow(performance.now());
    }
  }
  renderDeviceBar();
  simulator.refreshDevice();
  if (updateUrl) syncUrl({ push });
}

async function selectDeviceModel(deviceModel, { updateUrl = true, push = false, openWorkspace = false } = {}) {
  if (deviceLocked) return;
  const nextId = getDeviceProfile(deviceModel).id;
  const changed = nextId !== activeDeviceModel;
  activeDeviceModel = nextId;
  simDeviceModel = nextId;
  hasSelectedDevice = true;

  if (nextId !== "serial") {
    if (activeReleaseEntry?.schema?.legacy && nextId !== "midi") {
      activeReleaseEntry = await releaseRegistry.resolveRelease(releaseRegistry.getLatestVersion());
      virtualDevice.setFirmwareVersion(activeReleaseEntry.resolvedVersion, performance.now());
    }
    if (changed || virtualDevice.deviceModel !== nextId) {
      virtualDevice.setDeviceModel(nextId, { now: performance.now() });
      if (!virtualDevice.config.messages["1"]) {
        virtualDevice.execCommand("/msg 1 cq cq de n6mts n6mts k", performance.now());
        virtualDevice.saveNow(performance.now());
      }
    }
  }

  renderDeviceBar();
  await configurator.setDeviceContext(activeDeviceModel, activeReleaseEntry);
  simulator.refreshDevice();

  if (openWorkspace) {
    switchView("configurator", { updateUrl, push });
  } else if (updateUrl) {
    syncUrl({ push });
  }
}

for (const pill of configDevicePills) {
  pill.addEventListener("click", () => selectDeviceModel(pill.dataset.deviceChoice, { push: true }));
}
for (const pill of simDevicePills) {
  pill.addEventListener("click", () => selectSimDeviceModel(pill.dataset.deviceChoice, { push: true }));
}

// Persistent connection banner & interactive header status pill
$("btn-banner-disconnect").addEventListener("click", () => configurator.disconnect());
$("btn-banner-save").addEventListener("click", () => configurator.saveNow());
$("btn-banner-open-config").addEventListener("click", () => {
  switchView("configurator", { push: true });
});
$("header-connection-pill").addEventListener("click", () => {
  if (connectionState.connected) {
    if (currentView !== "configurator") switchView("configurator", { push: true });
    configurator.scrollToConnection();
  } else {
    configurator.connectUsb({ fromLaunchpad: currentView === "launchpad" });
  }
});

// Launchpad model cards & quick actions
for (const card of document.querySelectorAll<HTMLButtonElement>(".launch-model-card[data-launch-device]")) {
  card.addEventListener("click", () => {
    selectDeviceModel(card.dataset.launchDevice, { push: true, openWorkspace: true });
  });
}

$("btn-launch-connect-usb").addEventListener("click", () => configurator.connectUsb({ fromLaunchpad: true }));
$("btn-launch-reconnect").addEventListener("click", () => configurator.reconnectAuthorizedPort({ fromLaunchpad: true }));
$("btn-workspace-serial-connect").addEventListener("click", () => configurator.connectUsb({ fromLaunchpad: false }));
$("btn-launch-import-dump").addEventListener("click", () => configurator.openImportDump());
$("btn-launch-flasher").addEventListener("click", () => configurator.openFlasher());
$("btn-launch-flasher-inline").addEventListener("click", () => configurator.openFlasher());

// Keep Launchpad & Workspace "Show all serial ports" checkboxes synced
$("chk-launch-all-ports").addEventListener("change", (e) => {
  $("chk-show-all-ports").checked = e.target.checked;
});
$("chk-show-all-ports").addEventListener("change", (e) => {
  $("chk-launch-all-ports").checked = e.target.checked;
});

releaseSelect.addEventListener("change", async () => {
  if (deviceLocked || activeDeviceModel === "serial") return;
  const version = releaseSelect.value;
  const isOriginal = version === "original-midi" || version === "legacy-midi";
  activeReleaseEntry = await releaseRegistry.resolveRelease(version, { legacy: isOriginal });
  if (isOriginal && activeDeviceModel !== "midi") {
    activeDeviceModel = "midi";
    simDeviceModel = "midi";
    virtualDevice.setDeviceModel("midi", { now: performance.now() });
  }
  virtualDevice.setFirmwareVersion(version, performance.now());
  renderDeviceBar();
  syncUrl();
  await configurator.setDeviceContext(activeDeviceModel, activeReleaseEntry);
  simulator.refreshDevice();
});

// Global drag-and-drop for .json presets or .txt /dump files anywhere in the app
let dragDepth = 0;
const dropOverlay = $("drop-overlay");
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});
window.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
});
window.addEventListener("dragleave", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener("drop", async (e) => {
  dragDepth = 0;
  dropOverlay.hidden = true;
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  await configurator.importDroppedFile(file);
});

// Browser Back / Forward navigation across Launchpad, Configurator, and Simulator
// Preserves active WebSerial / WebMIDI / WebAudio connections without reloading the page.
window.addEventListener("popstate", (ev) => {
  const params = resolveUrlParams(window.location.search);
  const st = (ev.state && typeof ev.state === "object") ? ev.state : null;

  // Never drop an active USB WebSerial connection back to unconnected Launchpad
  if (deviceLocked) {
    const targetView = (st?.view === "simulator" || params.view === "simulator" || window.location.hash === "#simulator")
      ? "simulator"
      : "configurator";
    if (targetView === "simulator" && params.hasExplicitDevice) {
      selectSimDeviceModel(params.device, { updateUrl: false });
    }
    switchView(targetView, { updateUrl: false });
    return;
  }

  if (!params.hasExplicitDevice && window.location.hash !== "#simulator") {
    hasSelectedDevice = false;
    switchView("launchpad", { updateUrl: false });
    return;
  }
  if (params.hasExplicitDevice) {
    selectDeviceModel(params.device, { updateUrl: false });
  } else {
    hasSelectedDevice = Boolean(st?.hasSelectedDevice);
    simulator.refreshDevice();
  }
  switchView(params.view || (window.location.hash === "#simulator" ? "simulator" : "configurator"), { updateUrl: false });
});

// Initialize release dropdown immediately with bundled entries, then refresh from release tree asynchronously
populateReleaseSelect(Object.values(BUNDLED_RELEASES).map((r) => ({ version: r.version, label: r.label })));
renderDeviceBar();

releaseRegistry.loadIndex().then(async (index) => {
  populateReleaseSelect(index.releases);
  if (!deviceLocked) {
    const targetVer = initialParams.release || (index.source === "remote" ? index.latest : null);
    if (targetVer) {
      const isOrig = targetVer === "original-midi" || targetVer === "legacy-midi";
      activeReleaseEntry = await releaseRegistry.resolveRelease(targetVer, { legacy: isOrig });
      renderDeviceBar();
      configurator.refresh();
    }
  }
}).catch(() => {
  // Offline — bundled releases remain active
});

switchView(currentView, { updateUrl: initialParams.hasExplicitDevice || Boolean(initialParams.view) });

if (initialParams.action === "flash") {
  configurator.openFlasher();
}
