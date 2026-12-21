/**
 * Application entry point for the HaliKey Pro Web Configurator & Simulator.
 */

import { VirtualHaliKeyPro } from "./sim/virtual_device.js";
import { HaliKeyAudioEngine } from "./sim/audio_engine.js";
import { initConfigurator } from "./ui_configurator.js";
import { initSimulator } from "./ui_simulator.js";

const $ = (id) => document.getElementById(id);

// Optional branding override (mirroring SmittyHalibut/RPI_Uploader branding.js).
// Setting window.HALIKEY_CONFIG_BRANDING = { official: true } hides the
// unofficial community notice when hosted officially by Halibut Electronics.
const branding = globalThis.HALIKEY_CONFIG_BRANDING || {};
if (branding.repoUrl) {
  $("header-repo-link").href = branding.repoUrl;
}
if (branding.official) {
  $("unofficial-badge").hidden = true;
  $("unofficial-banner").hidden = true;
  $("brand-subtitle").textContent = branding.subtitle || "Halibut Electronics · Configurator & Simulator";
  document.title = branding.title || "HaliKey Pro Configurator & Simulator — Halibut Electronics";
  $("footer-brand").innerHTML = "<strong>Halibut Electronics</strong> · HaliKey Pro Web Configurator &amp; Simulator";
}

// Shared simulator & audio instances so Configurator <-> Virtual HaliKey Pro stay live-linked!
const virtualDevice = new VirtualHaliKeyPro({ now: performance.now(), deviceId: "7K3Q" });
// Seed Msg 1 with a friendly example so users can press Msg 1 immediately in Simulator
virtualDevice.execCommand("/msg 1 cq cq de n6mts n6mts k", performance.now());
virtualDevice.saveNow(performance.now());

const audioEngine = new HaliKeyAudioEngine();

// Theme handling (System -> Light -> Dark)
const THEME_KEY = "halikey-pro-theme";
function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    $("btn-theme").textContent = theme === "dark" ? "Dark" : "Light";
  } else {
    root.removeAttribute("data-theme");
    localStorage.removeItem(THEME_KEY);
    $("btn-theme").textContent = "Auto";
  }
}
applyTheme(localStorage.getItem(THEME_KEY) || "auto");
$("btn-theme").addEventListener("click", () => {
  const cur = localStorage.getItem(THEME_KEY) || "auto";
  const next = cur === "auto" ? "dark" : cur === "dark" ? "light" : "auto";
  applyTheme(next);
});

// View switching (Configurator vs. Simulator)
function switchView(view) {
  const isSim = view === "simulator";
  $("view-configurator").hidden = isSim;
  $("view-simulator").hidden = !isSim;
  $("tab-configurator").classList.toggle("active", !isSim);
  $("tab-configurator").setAttribute("aria-pressed", String(!isSim));
  $("tab-simulator").classList.toggle("active", isSim);
  $("tab-simulator").setAttribute("aria-pressed", String(isSim));
  if (history.replaceState) {
    history.replaceState(null, "", isSim ? "#simulator" : "#configurator");
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

$("tab-configurator").addEventListener("click", () => switchView("configurator"));
$("tab-simulator").addEventListener("click", () => switchView("simulator"));
$("intro-open-sim").addEventListener("click", () => switchView("simulator"));

const configurator = initConfigurator({
  virtualDevice,
  audioEngine,
  onSwitchView: switchView,
  onConnectionChange: ({ connected, kind, label }) => {
    const pill = $("header-connection-pill");
    pill.dataset.state = connected ? (kind === "webserial" ? "usb" : "virtual") : "offline";
    pill.textContent = connected ? label : "Offline";
  },
});

initSimulator({
  virtualDevice,
  audioEngine,
  onLinkConfigurator: () => {
    switchView("configurator");
    configurator.connectVirtual();
  },
});

if (window.location.hash === "#simulator") {
  switchView("simulator");
}
