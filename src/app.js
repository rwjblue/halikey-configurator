/**
 * Application entry point for the HaliKey Web Configurator & Simulator
 * (HaliKey Pro · HaliKey MIDI+ · HaliKey MIDI · HaliKey Serial + Versioned Firmware Release Tree).
 *
 * Supports direct deep-linking via query parameters:
 *   ?device=pro | ?device=midi-plus | ?device=midi | ?device=serial
 *   (plus optional ?view=simulator or #simulator)
 */

import { DEFAULT_FIRMWARE_VERSION, getDeviceProfile, resolveUrlParams } from "./model.js";
import { BUNDLED_RELEASES, ReleaseRegistry } from "./release_registry.js";
import { VirtualHaliKeyPro } from "./sim/virtual_device.js";
import { HaliKeyAudioEngine } from "./sim/audio_engine.js";
import { initConfigurator } from "./ui_configurator.js";
import { initSimulator } from "./ui_simulator.js";

const $ = (id) => document.getElementById(id);

// Optional branding & release-tree override (mirroring SmittyHalibut/RPI_Uploader branding.js).
const branding = globalThis.HALIKEY_CONFIG_BRANDING || {};
if (branding.repoUrl) {
  $("header-repo-link").href = branding.repoUrl;
}
if (branding.official) {
  $("unofficial-badge").hidden = true;
  $("unofficial-banner").hidden = true;
  $("brand-subtitle").textContent = branding.subtitle || "Halibut Electronics · Configurator & Simulator";
  document.title = branding.title || "HaliKey Configurator & Simulator — Halibut Electronics";
  $("footer-brand").innerHTML = "<strong>Halibut Electronics</strong> · HaliKey Web Configurator &amp; Simulator (Pro · MIDI+ · MIDI · Serial)";
}

// Resolve initial device, view, and optional releaseBaseUrl from URL
const initialParams = resolveUrlParams(window.location.search);

// Versioned firmware release artifact registry
const effectiveReleaseBaseUrl = initialParams.releaseBaseUrl || branding.releaseBaseUrl || null;
const releaseRegistry = new ReleaseRegistry({
  ...(effectiveReleaseBaseUrl ? { releaseBaseUrl: effectiveReleaseBaseUrl } : {}),
  ...(branding.flasherBaseUrl ? { flasherBaseUrl: branding.flasherBaseUrl } : {}),
});

let activeDeviceModel = initialParams.device;
let currentView = initialParams.view || (window.location.hash === "#simulator" ? "simulator" : "configurator");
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

function syncUrl({ push = false } = {}) {
  if (!history.replaceState) return;
  const url = new URL(window.location.href);
  url.searchParams.set("device", activeDeviceModel);
  url.searchParams.delete("model");
  url.searchParams.delete("view");
  url.hash = currentView === "simulator" ? "#simulator" : "#configurator";
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (push && history.pushState) history.pushState(null, "", next);
  else history.replaceState(null, "", next);
}

// Shared simulator & audio instances so Configurator <-> Virtual HaliKey stay live-linked!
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
const themeButtons = [...document.querySelectorAll(".theme-opt[data-theme-choice]")];
function applyTheme(theme) {
  const mode = theme === "light" || theme === "dark" ? theme : "auto";
  const root = document.documentElement;
  if (mode === "light" || mode === "dark") {
    root.setAttribute("data-theme", mode);
    localStorage.setItem(THEME_KEY, mode);
  } else {
    root.removeAttribute("data-theme");
    localStorage.removeItem(THEME_KEY);
  }
  for (const btn of themeButtons) {
    const active = btn.dataset.themeChoice === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
}
applyTheme(localStorage.getItem(THEME_KEY) || "auto");
for (const btn of themeButtons) {
  btn.addEventListener("click", () => applyTheme(btn.dataset.themeChoice));
}

// View switching (Configurator vs. Simulator)
function switchView(view, { updateUrl = true } = {}) {
  currentView = view === "simulator" ? "simulator" : "configurator";
  const isSim = currentView === "simulator";
  $("view-configurator").hidden = isSim;
  $("view-simulator").hidden = !isSim;
  $("tab-configurator").classList.toggle("active", !isSim);
  $("tab-configurator").setAttribute("aria-pressed", String(!isSim));
  $("tab-simulator").classList.toggle("active", isSim);
  $("tab-simulator").setAttribute("aria-pressed", String(isSim));
  if (updateUrl) syncUrl();
  window.scrollTo({ top: 0, behavior: "instant" });
}

$("tab-configurator").addEventListener("click", () => switchView("configurator"));
$("tab-simulator").addEventListener("click", () => switchView("simulator"));
$("intro-open-sim").addEventListener("click", () => switchView("simulator"));
$("btn-serial-open-sim").addEventListener("click", () => switchView("simulator"));

// Model & Release Bar UI synchronization (shared between Configurator offline strip & Simulator picker)
const devicePills = [...document.querySelectorAll(".model-chip[data-device-choice]")];
const releaseSelect = $("select-firmware-release");
const releaseBadge = $("release-source-badge");
let connectionKind = "offline"; // "offline" | "virtual" | "webserial"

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

function renderDeviceBar() {
  const profile = getDeviceProfile(activeDeviceModel);
  const isSerial = !profile.hasFirmware;

  for (const pill of devicePills) {
    const active = pill.dataset.deviceChoice === activeDeviceModel;
    pill.classList.toggle("active", active);
    pill.setAttribute("aria-pressed", String(active));
    pill.disabled = deviceLocked && !active;
  }

  // Hide offline model switcher completely when real USB hardware is connected
  const strip = $("offline-model-strip");
  const hero = $("usb-connect-hero");
  const relWrap = $("release-selector-wrap");
  const stripLabel = $("offline-model-label");

  if (strip) {
    strip.hidden = deviceLocked;
    strip.classList.toggle("is-standalone", isSerial && !deviceLocked);
  }
  if (hero) {
    hero.hidden = isSerial && !deviceLocked;
  }
  if (relWrap) {
    relWrap.hidden = isSerial;
  }
  if (stripLabel) {
    if (isSerial) {
      stripLabel.textContent = "Viewing HaliKey Serial (no firmware — pick Pro, MIDI+, or MIDI to connect USB):";
    } else if (connectionKind === "virtual") {
      stripLabel.textContent = "Demo model:";
    } else {
      stripLabel.textContent = "No unit connected? Browse or plan offline:";
    }
  }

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
  onDeviceChange: ({ deviceModel, releaseEntry, locked }) => {
    if (deviceModel) activeDeviceModel = getDeviceProfile(deviceModel).id;
    if (releaseEntry) activeReleaseEntry = releaseEntry;
    if (typeof locked === "boolean") deviceLocked = locked;
    renderDeviceBar();
    syncUrl();
    simulator.refreshDevice();
  },
  onSwitchView: switchView,
  onConnectionChange: ({ connected, kind, label }) => {
    connectionKind = connected ? kind : "offline";
    const pill = $("header-connection-pill");
    pill.dataset.state = connected ? (kind === "webserial" ? "usb" : "virtual") : "offline";
    if (!connected) {
      pill.textContent = "Offline";
    } else if (kind === "virtual") {
      pill.textContent = `Demo Mode · ${getDeviceProfile(activeDeviceModel).shortName}`;
    } else {
      pill.textContent = label;
    }
    renderDeviceBar();
  },
});

const simulator = initSimulator({
  virtualDevice,
  audioEngine,
  getActiveDevice: () => activeDeviceModel,
  getActiveRelease: () => activeReleaseEntry,
  onLinkConfigurator: () => {
    switchView("configurator");
    configurator.connectVirtual();
  },
});

async function selectDeviceModel(deviceModel, { updateUrl = true } = {}) {
  if (deviceLocked) return;
  const nextId = getDeviceProfile(deviceModel).id;
  if (nextId === activeDeviceModel) return;
  activeDeviceModel = nextId;

  if (nextId !== "serial") {
    if (activeReleaseEntry?.schema?.legacy && nextId !== "midi") {
      activeReleaseEntry = await releaseRegistry.resolveRelease(releaseRegistry.getLatestVersion());
      virtualDevice.setFirmwareVersion(activeReleaseEntry.resolvedVersion, performance.now());
    }
    virtualDevice.setDeviceModel(nextId, performance.now());
    if (!virtualDevice.config.messages["1"]) {
      virtualDevice.execCommand("/msg 1 cq cq de n6mts n6mts k", performance.now());
      virtualDevice.saveNow(performance.now());
    }
  }

  renderDeviceBar();
  if (updateUrl) syncUrl();
  await configurator.setDeviceContext(activeDeviceModel, activeReleaseEntry);
  simulator.refreshDevice();
}

for (const pill of devicePills) {
  pill.addEventListener("click", () => selectDeviceModel(pill.dataset.deviceChoice));
}
$("btn-jump-serial").addEventListener("click", () => {
  selectDeviceModel("serial");
  window.scrollTo({ top: 0, behavior: "smooth" });
});

releaseSelect.addEventListener("change", async () => {
  if (deviceLocked || activeDeviceModel === "serial") return;
  const version = releaseSelect.value;
  const isOriginal = version === "original-midi" || version === "legacy-midi";
  activeReleaseEntry = await releaseRegistry.resolveRelease(version, { legacy: isOriginal });
  if (isOriginal && activeDeviceModel !== "midi") {
    activeDeviceModel = "midi";
    virtualDevice.setDeviceModel("midi", performance.now());
  }
  virtualDevice.setFirmwareVersion(version, performance.now());
  renderDeviceBar();
  syncUrl();
  await configurator.setDeviceContext(activeDeviceModel, activeReleaseEntry);
  simulator.refreshDevice();
});

// React if user navigates back/forward across ?device= links
window.addEventListener("popstate", () => {
  const params = resolveUrlParams(window.location.search);
  selectDeviceModel(params.device, { updateUrl: false });
  if (params.view || window.location.hash === "#simulator") {
    switchView(params.view || "simulator", { updateUrl: false });
  }
});

// Initialize release dropdown immediately with bundled entries, then refresh from release tree asynchronously
populateReleaseSelect(Object.values(BUNDLED_RELEASES).map((r) => ({ version: r.version, label: r.label })));
renderDeviceBar();

releaseRegistry.loadIndex().then(async (index) => {
  populateReleaseSelect(index.releases);
  if (!deviceLocked && index.source === "remote") {
    activeReleaseEntry = await releaseRegistry.resolveRelease(index.latest);
    renderDeviceBar();
    configurator.refresh();
  }
}).catch(() => {
  // Offline — bundled releases remain active
});

switchView(currentView, { updateUrl: initialParams.hasExplicitDevice || Boolean(initialParams.view) });
