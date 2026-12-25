/**
 * Option Pro-B: Hardware-Anchored Scannable Workbench for HaliKey Pro v3.0.
 *
 * Features a live-annotated Top/Front/Back chassis map at top (clickable hotspots
 * with live button captions, knob modes/ranges, LED %, jack badges, and diff dots)
 * followed by 6 scannable compound hardware modules:
 *   1. Keyer Mode & Speed
 *   2. Headphone Audio & Volume Knobs
 *   3. Jacks & Physical Inputs (Front Paddles TRRS, Back PTT TRRS, OHIS RJ45, Knobs)
 *   4. Top Blue Buttons & CW Messages (unified!)
 *   5. Automatic PTT & Break-In
 *   6. Front LEDs & Advanced Diagnostics
 */

import {
  DIGITAL_ACTIONS,
  KEYER_MODES,
  KNOB_ACTIONS,
  KNOB_INPUT_IDS,
  MESSAGE_SLOTS,
} from "../../model.ts";
import { createHardwarePanel } from "../../panel_svg.ts";
import { pulseTargetElement, type ConfigViewContext } from "../config_context.ts";
import {
  createAdvancedDiagnosticsDrawer,
  createJackCardWidget,
  createLedWidget,
  createMessagesWidget,
  createPartialKeyToggle,
  createPttTimingWidget,
  createSettingSwitch,
  createSpeedWidget,
} from "../widgets/controls.ts";
import type { DeviceLayoutHandle } from "./midi_layout.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag: string, attrs: Record<string, string | number> = {}, text?: string) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

const MODE_DESCRIPTIONS: Record<string, { badge: string; detail: string }> = {
  b: { badge: "Note 30 · ~2ms sidetone", detail: "Squeeze finishes the opposite element after release." },
  a: { badge: "Note 30 · ~2ms sidetone", detail: "Stops cleanly on release (optional element memory)." },
  straight: { badge: "Note 30 · ~2ms sidetone", detail: "Direct straight key closure on Tip / Left Paddle." },
  sw: { badge: "Notes 20 & 21 · Computer keyer", detail: "Sends raw paddles to software; no live hardware sidetone." },
};

function shortActionTag(act: string) {
  if (act === "left-paddle") return "Dit";
  if (act === "right-paddle") return "Dah";
  if (act === "straight-key") return "Key";
  if (act === "ptt") return "PTT";
  if (act?.startsWith("msg")) return `M${act.slice(3)}`;
  return "—";
}

export function mountProLayout(container: HTMLElement): DeviceLayoutHandle {
  let latestCtx: ConfigViewContext | null = null;
  container.textContent = "";

  const root = document.createElement("div");
  root.className = "view-section pro-workbench-layout";

  // --- 0. Live-Annotated Hardware Map ---
  const hwCard = document.createElement("section");
  hwCard.className = "card hardware-preview-card";
  hwCard.id = "sec-pro-hardware";

  const hwHead = document.createElement("div");
  hwHead.className = "row spread";
  const hwText = document.createElement("div");
  const hwH = document.createElement("h2");
  hwH.textContent = "HaliKey Pro v3.0 Live Hardware Map";
  const hwSub = document.createElement("p");
  hwSub.className = "small muted";
  hwSub.textContent = "Live button captions, knob ranges, jack labels, and pending diffs. Click any control, jack, OLED, or LED to jump straight to it.";
  hwText.append(hwH, hwSub);

  const trySimBtn = document.createElement("button");
  trySimBtn.type = "button";
  trySimBtn.className = "btn btn-secondary btn-sm";
  trySimBtn.textContent = "Load draft into Simulator →";
  trySimBtn.addEventListener("click", () => latestCtx?.loadIntoSimulator());
  hwHead.append(hwText, trySimBtn);

  const panelMount = document.createElement("div");
  panelMount.className = "panel-mount";
  hwCard.append(hwHead, panelMount);
  root.append(hwCard);

  // --- Quick Section Nav (6 pills with live diff counts) ---
  const nav = document.createElement("nav");
  nav.className = "section-nav";
  nav.setAttribute("aria-label", "HaliKey Pro configuration sections");
  const navPills: Record<string, { a: HTMLAnchorElement; count: HTMLElement }> = {};
  for (const [id, label] of [
    ["sec-pro-keyer", "1. Keyer & Speed"],
    ["sec-pro-audio", "2. Audio & Knobs"],
    ["sec-pro-jacks", "3. Jacks & Wiring"],
    ["sec-pro-messages", "4. Buttons & Messages"],
    ["sec-pro-ptt", "5. Auto-PTT"],
    ["sec-pro-leds", "6. LEDs & Advanced"],
  ] as const) {
    const a = document.createElement("a");
    a.href = `#${id}`;
    a.className = "pill-link";
    const span = document.createElement("span");
    span.textContent = label;
    const count = document.createElement("span");
    count.className = "pill-diff-dot";
    count.hidden = true;
    a.append(span, count);
    navPills[id] = { a, count };
    nav.append(a);
  }
  root.append(nav);

  // --- MODULE 1: Keyer Mode & Speed ---
  const secKeyer = document.createElement("section");
  secKeyer.className = "card config-section";
  secKeyer.id = "sec-pro-keyer";
  const keyerHead = document.createElement("div");
  keyerHead.className = "row spread";
  const keyerHeadText = document.createElement("div");
  keyerHeadText.innerHTML = `<h2>1. Keyer Mode &amp; Speed</h2><p class="small muted">Choose hardware iambic/straight keying or pass raw paddles to computer software, then tune speed &amp; knob range.</p>`;
  const keyerIncBtn = document.createElement("button");
  keyerIncBtn.type = "button";
  keyerIncBtn.className = "btn btn-ghost btn-sm partial-bulk-btn";
  keyerIncBtn.textContent = "Include all Keyer";
  keyerIncBtn.addEventListener("click", () => {
    latestCtx?.includeGroup({ settings: ["mode", "amemory", "swmsg", "wpm", "wordWpm", "wpmmin", "wpmmax", "weights"] }, "Included all Keyer & Speed settings.");
  });
  keyerHead.append(keyerHeadText, keyerIncBtn);

  // Segmented Mode Cards
  const modeBox = document.createElement("div");
  modeBox.className = "compound-box";
  modeBox.id = "widget-mode";
  const modeHead = document.createElement("div");
  modeHead.className = "row spread";
  const modeLbl = document.createElement("div");
  modeLbl.innerHTML = `<strong>Operating Mode</strong> (<code>/mode</code>)`;
  const modeMetaRight = document.createElement("div");
  modeMetaRight.className = "row";
  const modeDiff = document.createElement("span");
  modeDiff.className = "diff-chip";
  modeDiff.hidden = true;
  const modePartial = createPartialKeyToggle("setting", "mode");
  modeMetaRight.append(modeDiff, modePartial.element);
  modeHead.append(modeLbl, modeMetaRight);

  const modeGrid = document.createElement("div");
  modeGrid.className = "mode-cards-grid";
  modeGrid.setAttribute("role", "radiogroup");
  modeGrid.setAttribute("aria-label", "HaliKey Pro operating mode");

  const modeButtons: Array<{ id: string; btn: HTMLButtonElement }> = [];
  for (const m of KEYER_MODES) {
    const info = MODE_DESCRIPTIONS[m.id] || { badge: "", detail: "" };
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mode-card-btn";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    const t = document.createElement("div");
    t.className = "mode-card-title";
    t.textContent = m.label;
    const b = document.createElement("div");
    b.className = "mode-card-badge mono";
    b.textContent = info.badge;
    const d = document.createElement("div");
    d.className = "mode-card-desc small muted";
    d.textContent = info.detail;
    btn.append(t, b, d);
    btn.addEventListener("click", () => latestCtx?.setSetting("mode", m.id));
    modeButtons.push({ id: m.id, btn });
    modeGrid.append(btn);
  }

  // Mode-conditional switches (amemory + swmsg)
  const modeDepRow = document.createElement("div");
  modeDepRow.className = "mode-dep-grid";
  const amemorySwitch = createSettingSwitch("amemory", "Iambic A Element Memory (/amemory)", "Remembers the opposite paddle tapped during an element (Iambic A only).");
  const swmsgSwitch = createSettingSwitch("swmsg", "Allow Stored Messages in Software Keyer (/swmsg)", "Transmit Msg 1–4 over MIDI Note 30 while paddles stay in Software Keyer mode.");
  modeDepRow.append(amemorySwitch.element, swmsgSwitch.element);

  modeBox.append(modeHead, modeGrid, modeDepRow);

  const speedWidget = createSpeedWidget({ hasSpeedKnob: true });
  secKeyer.append(keyerHead, modeBox, speedWidget.element);
  root.append(secKeyer);

  // --- MODULE 2: Headphone Audio & Volume Knobs ---
  const secAudio = document.createElement("section");
  secAudio.className = "card config-section";
  secAudio.id = "sec-pro-audio";
  const audioHead = document.createElement("div");
  audioHead.className = "row spread";
  const audioHeadText = document.createElement("div");
  audioHeadText.innerHTML = `<h2>2. Headphone Audio &amp; Volume Knobs</h2><p class="small muted">Built-in ~2 ms hardware sidetone generator and USB/Morse front knob mixing into CTIA &amp; OHIS headsets.</p>`;
  const audioIncBtn = document.createElement("button");
  audioIncBtn.type = "button";
  audioIncBtn.className = "btn btn-ghost btn-sm partial-bulk-btn";
  audioIncBtn.textContent = "Include all Audio";
  audioIncBtn.addEventListener("click", () => {
    latestCtx?.includeGroup({ settings: ["volmode", "sidetone", "tone", "ramp"] }, "Included all Audio & Sidetone settings.");
  });
  audioHead.append(audioHeadText, audioIncBtn);

  const audioGrid = document.createElement("div");
  audioGrid.className = "pro-audio-grid";

  // 2A. Visual Audio Mixer (volmode)
  const mixerBox = document.createElement("div");
  mixerBox.className = "compound-box";
  mixerBox.id = "widget-volmode";
  const mixerHead = document.createElement("div");
  mixerHead.className = "row spread";
  const mixerTitle = document.createElement("div");
  mixerTitle.innerHTML = `<strong>Front Volume Knob Mixing</strong> (<code>/volmode</code>)`;
  const mixerRight = document.createElement("div");
  mixerRight.className = "row";
  const mixerDiff = document.createElement("span");
  mixerDiff.className = "diff-chip";
  mixerDiff.hidden = true;
  const mixerPartial = createPartialKeyToggle("setting", "volmode");
  mixerRight.append(mixerDiff, mixerPartial.element);
  mixerHead.append(mixerTitle, mixerRight);

  const mixerCards = document.createElement("div");
  mixerCards.className = "volmode-cards";
  mixerCards.setAttribute("role", "radiogroup");
  mixerCards.setAttribute("aria-label", "USB and Morse volume knob mixing mode");

  const makeMixerSvg = (isAll: boolean) => {
    const svg = svgEl("svg", { viewBox: "0 0 330 68", class: "volmode-svg", "aria-hidden": "true" });
    svg.append(svgEl("rect", { x: 1, y: 1, width: 328, height: 66, rx: 6, fill: "#0a1122", stroke: "#263759" }));
    const drawNode = (x: number, y: number, w: number, label: string, stroke: string, fill: string, textFill: string) => {
      svg.append(svgEl("rect", { x, y, width: w, height: 20, rx: 4, fill, stroke, "stroke-width": 1.2 }));
      svg.append(svgEl("text", { x: x + w / 2, y: y + 13.5, fill: textFill, "font-size": 9, "font-family": "var(--font-mono)", "font-weight": 700, "text-anchor": "middle" }, label));
    };
    svg.append(svgEl("text", { x: 10, y: 23, fill: "#93c5fd", "font-size": 9.5, "font-family": "var(--font-mono)", "font-weight": 700 }, "USB RX"));
    svg.append(svgEl("text", { x: 10, y: 50, fill: "#86efac", "font-size": 9.5, "font-family": "var(--font-mono)", "font-weight": 700 }, "Sidetone"));
    if (!isAll) {
      svg.append(svgEl("path", { d: "M54 19 H84 M168 19 H228 V34 M64 46 H84 M176 46 H228 V34 M228 34 H260", fill: "none", stroke: "#64748b", "stroke-width": 1.6 }));
      drawNode(84, 9, 84, "USB Knob", "#38bdf8", "#10243d", "#bae6fd");
      drawNode(84, 36, 92, "Morse Knob", "#22c55e", "#0e2d20", "#bbf7d0");
      svg.append(svgEl("circle", { cx: 228, cy: 34, r: 8, fill: "#1e293b", stroke: "#64748b" }));
      svg.append(svgEl("text", { x: 228, y: 37.5, fill: "#e2e8f0", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "+"));
      drawNode(260, 24, 60, "Phones", "#818eff", "#182047", "#e0e7ff");
    } else {
      svg.append(svgEl("path", { d: "M54 19 H172 V34 M64 46 H78 M158 46 H172 V34 M172 34 H188 M258 34 H268", fill: "none", stroke: "#64748b", "stroke-width": 1.6 }));
      drawNode(78, 36, 80, "Morse Rel", "#22c55e", "#0e2d20", "#bbf7d0");
      svg.append(svgEl("circle", { cx: 172, cy: 34, r: 8, fill: "#1e293b", stroke: "#64748b" }));
      svg.append(svgEl("text", { x: 172, y: 37.5, fill: "#e2e8f0", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "+"));
      drawNode(188, 24, 70, "USB Master", "#38bdf8", "#10243d", "#bae6fd");
      drawNode(268, 24, 52, "Phones", "#818eff", "#182047", "#e0e7ff");
    }
    return svg;
  };

  const volButtons: Array<{ id: string; btn: HTMLButtonElement }> = [];
  for (const opt of [
    { id: "usb", title: "Independent Knobs (usb)", desc: "USB knob adjusts computer RX audio only; Morse knob adjusts sidetone independently." },
    { id: "all", title: "Master + Relative (all)", desc: "USB knob is Master volume for everything; Morse knob sets sidetone balance relative to RX." },
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "volmode-card-btn";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    const t = document.createElement("div");
    t.className = "mode-card-title";
    t.textContent = opt.title;
    const d = document.createElement("div");
    d.className = "small muted";
    d.textContent = opt.desc;
    btn.append(t, makeMixerSvg(opt.id === "all"), d);
    btn.addEventListener("click", () => latestCtx?.setSetting("volmode", opt.id));
    volButtons.push({ id: opt.id, btn });
    mixerCards.append(btn);
  }
  mixerBox.append(mixerHead, mixerCards);

  // 2B. Sidetone Generator (sidetone + tone + ramp + live Test Beep)
  const sideBox = document.createElement("div");
  sideBox.className = "compound-box";
  sideBox.id = "widget-sidetone";

  const sideTop = document.createElement("div");
  sideTop.className = "row spread";
  const sideSwitch = createSettingSwitch("sidetone", "Hardware Sidetone (/sidetone)", "Hear ~2 ms CW tone in CTIA & OHIS headphones.");
  const beepBtn = document.createElement("button");
  beepBtn.type = "button";
  beepBtn.className = "btn btn-secondary btn-sm";
  beepBtn.textContent = "🔊 Test beep";
  beepBtn.addEventListener("click", () => {
    if (!latestCtx) return;
    latestCtx.audioEngine.beep(latestCtx.effective.settings.tone ?? 600, latestCtx.effective.settings.ramp ?? 5, 240);
  });
  sideTop.append(sideSwitch.element, beepBtn);

  const sideSwNote = document.createElement("div");
  sideSwNote.className = "small jack-inline-warn";
  sideSwNote.hidden = true;
  sideSwNote.textContent = "In Software Keyer mode, HaliKey Pro hardware sidetone only plays during /playmsg (your computer makes live keying sidetone).";

  const sideControls = document.createElement("div");
  sideControls.className = "side-controls";

  // Tone pitch slider + OLED zone indicator
  const toneWrap = document.createElement("div");
  toneWrap.className = "tone-field";
  const toneHead = document.createElement("div");
  toneHead.className = "row spread";
  const toneLbl = document.createElement("div");
  toneLbl.innerHTML = `<strong>Sidetone Pitch</strong> (<code>/tone</code>)`;
  const toneMetaRight = document.createElement("div");
  toneMetaRight.className = "row";
  const toneDiff = document.createElement("span");
  toneDiff.className = "diff-chip";
  toneDiff.hidden = true;
  const tonePartial = createPartialKeyToggle("setting", "tone");
  toneMetaRight.append(toneDiff, tonePartial.element);
  toneHead.append(toneLbl, toneMetaRight);

  const toneRow = document.createElement("div");
  toneRow.className = "slider-field-row";
  const toneSlider = document.createElement("input");
  toneSlider.type = "range";
  toneSlider.min = "200";
  toneSlider.max = "1600";
  toneSlider.step = "10";
  toneSlider.className = "range-slider";
  toneSlider.setAttribute("aria-label", "Sidetone pitch frequency slider");
  const toneNum = document.createElement("input");
  toneNum.type = "number";
  toneNum.min = "10";
  toneNum.max = "4000";
  toneNum.step = "10";
  toneNum.className = "input num-pill";
  toneNum.setAttribute("aria-label", "Sidetone pitch in Hertz");
  const toneUnit = document.createElement("span");
  toneUnit.className = "small muted mono";
  toneUnit.textContent = "Hz";
  toneRow.append(toneSlider, toneNum, toneUnit);

  const toneZoneHint = document.createElement("div");
  toneZoneHint.className = "small muted";
  toneZoneHint.textContent = "OLED menu range: 300–1500 Hz (Serial CLI accepts 10–4000 Hz).";
  toneWrap.append(toneHead, toneRow, toneZoneHint);

  const commitTone = (raw: number) => {
    if (!latestCtx || !Number.isFinite(raw)) return;
    latestCtx.setSetting("tone", Math.max(10, Math.min(4000, Math.round(raw))));
  };
  toneSlider.addEventListener("input", () => commitTone(Number(toneSlider.value)));
  toneNum.addEventListener("change", () => commitTone(Number(toneNum.value)));

  // Ramp slider + SVG trapezoidal envelope
  const rampWrap = document.createElement("div");
  rampWrap.className = "ramp-field";
  const rampHead = document.createElement("div");
  rampHead.className = "row spread";
  const rampLbl = document.createElement("div");
  rampLbl.innerHTML = `<strong>Keying Envelope Ramp</strong> (<code>/ramp</code>)`;
  const rampMetaRight = document.createElement("div");
  rampMetaRight.className = "row";
  const rampDiff = document.createElement("span");
  rampDiff.className = "diff-chip";
  rampDiff.hidden = true;
  const rampPartial = createPartialKeyToggle("setting", "ramp");
  rampMetaRight.append(rampDiff, rampPartial.element);
  rampHead.append(rampLbl, rampMetaRight);

  const rampRow = document.createElement("div");
  rampRow.className = "slider-field-row";
  const rampSvg = svgEl("svg", { viewBox: "0 0 84 26", class: "ramp-env-svg", "aria-hidden": "true" });
  const rampPath = svgEl("path", { d: "M4 22 L16 5 L68 5 L80 22", fill: "none", stroke: "#4fc3f7", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" });
  rampSvg.append(rampPath);
  const rampSlider = document.createElement("input");
  rampSlider.type = "range";
  rampSlider.min = "1";
  rampSlider.max = "20";
  rampSlider.step = "1";
  rampSlider.className = "range-slider";
  rampSlider.setAttribute("aria-label", "Sidetone rise and fall ramp milliseconds");
  const rampNum = document.createElement("input");
  rampNum.type = "number";
  rampNum.min = "1";
  rampNum.max = "20";
  rampNum.step = "1";
  rampNum.className = "input num-pill";
  rampNum.setAttribute("aria-label", "Sidetone ramp ms numeric");
  const rampUnit = document.createElement("span");
  rampUnit.className = "small muted mono";
  rampUnit.textContent = "ms";
  rampRow.append(rampSvg, rampSlider, rampNum, rampUnit);
  rampWrap.append(rampHead, rampRow);

  const commitRamp = (raw: number) => {
    if (!latestCtx || !Number.isFinite(raw)) return;
    latestCtx.setSetting("ramp", Math.max(1, Math.min(20, Math.round(raw))));
  };
  rampSlider.addEventListener("input", () => commitRamp(Number(rampSlider.value)));
  rampNum.addEventListener("change", () => commitRamp(Number(rampNum.value)));

  sideControls.append(toneWrap, rampWrap);
  sideBox.append(sideTop, sideSwNote, sideControls);

  audioGrid.append(mixerBox, sideBox);
  secAudio.append(audioHead, audioGrid);
  root.append(secAudio);

  // --- MODULE 3: Jacks & Physical Inputs ---
  const secJacks = document.createElement("section");
  secJacks.className = "card config-section";
  secJacks.id = "sec-pro-jacks";

  const jacksHead = document.createElement("div");
  jacksHead.className = "row spread";
  const jacksHeadText = document.createElement("div");
  jacksHeadText.innerHTML = `<h2>3. Jacks &amp; Physical Inputs (<code>/map</code>)</h2><p class="small muted">Configure each 3.5mm TRRS socket directly alongside its pinout diagram, plus OHIS RJ45 and optional front knob remapping.</p>`;
  const jacksBtns = document.createElement("div");
  jacksBtns.className = "row";
  const incJacksBtn = document.createElement("button");
  incJacksBtn.type = "button";
  incJacksBtn.className = "btn btn-ghost btn-sm partial-bulk-btn";
  incJacksBtn.textContent = "Include all Inputs";
  incJacksBtn.addEventListener("click", () => {
    latestCtx?.includeGroup({
      mappings: ["paddle-tip", "paddle-ring", "paddle-sleeve", "ptt-tip", "ptt-ring", "ptt-sleeve", "ohis-ptt", ...KNOB_INPUT_IDS],
    }, "Included all Pro jack & knob mappings.");
  });
  const resetMapBtn = document.createElement("button");
  resetMapBtn.type = "button";
  resetMapBtn.className = "btn btn-ghost btn-sm";
  resetMapBtn.textContent = "Reset all defaults";
  resetMapBtn.addEventListener("click", () => latestCtx?.resetMappingsToDefaults());
  jacksBtns.append(incJacksBtn, resetMapBtn);
  jacksHead.append(jacksHeadText, jacksBtns);

  const jacksGrid = document.createElement("div");
  jacksGrid.className = "pro-jacks-grid";

  const paddleJackWidget = createJackCardWidget({
    socket: "paddle",
    title: "Front Paddles Socket (3.5mm TRRS)",
    subtitle: "Standard stereo paddles use Tip & Ring 1. Sleeve is a 3rd input via TRRS or CTIA splitter.",
    hasSleeve: true,
    showSwap: true,
    deviceModel: "pro",
    quickRecipes: [
      { label: "Factory Paddles", mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "none" }, settings: { swap: false } },
      { label: "Paddles + CTIA PTT", mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "ptt" } },
      { label: "Paddles + CQ Msg 1", mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "msg1" } },
    ],
  });

  const pttJackWidget = createJackCardWidget({
    socket: "ptt",
    title: "Back PTT Socket (3.5mm TRRS)",
    subtitle: "Tip is PTT by default. Ring 1 & Sleeve can drive a straight key or footswitch CQ message.",
    hasSleeve: true,
    showSwap: false,
    deviceModel: "pro",
    quickRecipes: [
      { label: "Factory PTT Only", mappings: { "ptt-tip": "ptt", "ptt-ring": "none", "ptt-sleeve": "none" } },
      { label: "PTT + Straight Key", mappings: { "ptt-tip": "ptt", "ptt-ring": "straight-key", "ptt-sleeve": "none" } },
      { label: "PTT + Footswitch CQ", mappings: { "ptt-tip": "ptt", "ptt-ring": "msg1", "ptt-sleeve": "none" } },
    ],
  });

  jacksGrid.append(paddleJackWidget.element, pttJackWidget.element);

  // Back OHIS RJ45 Port card
  const ohisCard = document.createElement("div");
  ohisCard.className = "compound-box ohis-card";
  ohisCard.id = "widget-ohis";
  const ohisRow = document.createElement("div");
  ohisRow.className = "row spread";
  const ohisLeft = document.createElement("div");
  ohisLeft.innerHTML = `<strong>Back OHIS Headset Port (RJ45 Pin 2)</strong> <code class="small muted">ohis-ptt</code><div class="small muted">Open Headset Interconnect Standard PTT line — typically kept on PTT or mapped to a contest CQ message.</div>`;
  const ohisRight = document.createElement("div");
  ohisRight.className = "row";
  const ohisSelect = document.createElement("select");
  ohisSelect.className = "select";
  ohisSelect.setAttribute("aria-label", "OHIS RJ45 Pin 2 action");
  for (const act of DIGITAL_ACTIONS) {
    const opt = document.createElement("option");
    opt.value = act.id;
    opt.textContent = act.label;
    ohisSelect.append(opt);
  }
  ohisSelect.addEventListener("change", () => latestCtx?.setMapping("ohis-ptt", ohisSelect.value));
  const ohisDiff = document.createElement("span");
  ohisDiff.className = "diff-chip";
  ohisDiff.hidden = true;
  const ohisPartial = createPartialKeyToggle("mapping", "ohis-ptt");
  ohisRight.append(ohisSelect, ohisDiff, ohisPartial.element);
  ohisRow.append(ohisLeft, ohisRight);
  ohisCard.append(ohisRow);

  // Collapsed Front Rotary Knob Remapping drawer
  const knobDetails = document.createElement("details");
  knobDetails.className = "sub-drawer knob-map-details";
  knobDetails.id = "widget-knobs-remap";
  const knobSummary = document.createElement("summary");
  const knobSumText = document.createElement("span");
  knobSumText.textContent = "Front Panel Rotary Knob Remapping (advanced)";
  const knobBadge = document.createElement("span");
  knobBadge.className = "badge";
  knobBadge.hidden = true;
  knobSummary.append(knobSumText, knobBadge);
  knobDetails.append(knobSummary);

  const knobGrid = document.createElement("div");
  knobGrid.className = "knobs-remap-grid";
  const knobRows: Array<{ id: string; box: HTMLElement; sel: HTMLSelectElement; diff: HTMLElement; partial: ReturnType<typeof createPartialKeyToggle> }> = [];
  for (const [id, label] of [
    ["usb-knob", "USB Knob (left)"],
    ["morse-knob", "Morse Knob (middle)"],
    ["speed-knob", "Speed Knob (right)"],
  ] as const) {
    const box = document.createElement("div");
    box.className = "map-item";
    box.dataset.inputId = id;
    const h = document.createElement("div");
    h.className = "row spread";
    const t = document.createElement("strong");
    t.textContent = label;
    const partial = createPartialKeyToggle("mapping", id);
    h.append(t, partial.element);
    const sel = document.createElement("select");
    sel.className = "select";
    sel.setAttribute("aria-label", `Function for ${label}`);
    for (const act of KNOB_ACTIONS) {
      const opt = document.createElement("option");
      opt.value = act.id;
      opt.textContent = act.label;
      sel.append(opt);
    }
    sel.addEventListener("change", () => latestCtx?.setMapping(id, sel.value));
    const diff = document.createElement("span");
    diff.className = "diff-chip";
    diff.hidden = true;
    box.append(h, sel, diff);
    knobGrid.append(box);
    knobRows.push({ id, box, sel, diff, partial });
  }
  knobDetails.append(knobGrid);

  secJacks.append(jacksHead, jacksGrid, ohisCard, knobDetails);
  root.append(secJacks);

  // --- MODULE 4: Top Blue Buttons & CW Messages (Unified!) ---
  const secMsgs = document.createElement("section");
  secMsgs.className = "card config-section";
  secMsgs.id = "sec-pro-messages";
  const msgHead = document.createElement("div");
  msgHead.className = "row spread";
  const msgHeadText = document.createElement("div");
  msgHeadText.innerHTML = `<h2>4. Top Blue Buttons &amp; CW Messages (<code>/msg 1–4</code>)</h2><p class="small muted">Edit stored messages right alongside the 4 top physical buttons (<code>← ↓ ↑ →</code>). Hold <strong>1+4</strong> on hardware to open the OLED menu.</p>`;
  const incMsgsBtn = document.createElement("button");
  incMsgsBtn.type = "button";
  incMsgsBtn.className = "btn btn-ghost btn-sm partial-bulk-btn";
  incMsgsBtn.textContent = "Include all Buttons & Messages";
  incMsgsBtn.addEventListener("click", () => {
    latestCtx?.includeGroup({
      messages: [...MESSAGE_SLOTS],
      mappings: ["button-1", "button-2", "button-3", "button-4"],
      settings: ["interrupt"],
    }, "Included all Top Buttons & CW Messages.");
  });
  msgHead.append(msgHeadText, incMsgsBtn);

  const interruptSwitch = createSettingSwitch("interrupt", "Paddles/key stop active message (/interrupt)", "Touching a paddle or straight key immediately aborts message playback.");
  const messagesWidget = createMessagesWidget({ pairWithButtons: true, compact: false });
  secMsgs.append(msgHead, interruptSwitch.element, messagesWidget.element);
  root.append(secMsgs);

  // --- MODULE 5: Automatic PTT & Break-In ---
  const secPtt = document.createElement("section");
  secPtt.className = "card config-section";
  secPtt.id = "sec-pro-ptt";
  const pttHead = document.createElement("div");
  pttHead.className = "row spread";
  const pttHeadText = document.createElement("div");
  pttHeadText.innerHTML = `<h2>5. Automatic PTT &amp; Break-In</h2><p class="small muted">Assert MIDI Note 31 automatically before keying or sending CW messages, with configurable lead and hang delays.</p>`;
  const incPttBtn = document.createElement("button");
  incPttBtn.type = "button";
  incPttBtn.className = "btn btn-ghost btn-sm partial-bulk-btn";
  incPttBtn.textContent = "Include all PTT";
  incPttBtn.addEventListener("click", () => {
    latestCtx?.includeGroup({ settings: ["pttkey", "pttlead", "ptthang", "breakin"] }, "Included all Automatic PTT settings.");
  });
  pttHead.append(pttHeadText, incPttBtn);
  const pttTimingWidget = createPttTimingWidget({ scopeLabel: "keying & CW messages" });
  secPtt.append(pttHead, pttTimingWidget.element);
  root.append(secPtt);

  // --- MODULE 6: Front LEDs & Advanced Diagnostics ---
  const secLeds = document.createElement("section");
  secLeds.className = "card config-section";
  secLeds.id = "sec-pro-leds";
  const ledsHead = document.createElement("div");
  ledsHead.className = "row spread";
  const ledsHeadText = document.createElement("div");
  ledsHeadText.innerHTML = `<h2>6. Front Panel LEDs</h2><p class="small muted">Controls the front Tx RGB status LED and Msgs 1–4 indicator LEDs.</p>`;
  const incLedBtn = document.createElement("button");
  incLedBtn.type = "button";
  incLedBtn.className = "btn btn-ghost btn-sm partial-bulk-btn";
  incLedBtn.textContent = "Include LEDs";
  incLedBtn.addEventListener("click", () => {
    latestCtx?.includeGroup({ settings: ["led", "ledbrightness"] }, "Included LED settings.");
  });
  ledsHead.append(ledsHeadText, incLedBtn);
  const ledWidget = createLedWidget();
  secLeds.append(ledsHead, ledWidget.element);
  root.append(secLeds);

  const advDrawer = createAdvancedDiagnosticsDrawer();
  root.append(advDrawer.element);

  container.append(root);

  // Wire Pro chassis hotspot clicks to exact compound widgets
  const focusTarget = (target: string) => {
    if (target === "connection") {
      latestCtx?.jumpToConnection();
    } else if (target === "keyer") {
      pulseTargetElement(modeBox);
    } else if (target === "audio") {
      pulseTargetElement(sideBox);
    } else if (target === "leds" || target === "device") {
      pulseTargetElement(ledWidget.element);
    } else if (target === "usb-knob" || target === "morse-knob") {
      pulseTargetElement(mixerBox);
    } else if (target === "speed-knob") {
      pulseTargetElement(speedWidget.element);
    } else if (target.startsWith("paddle-")) {
      pulseTargetElement(paddleJackWidget.element);
    } else if (target.startsWith("ptt-")) {
      pulseTargetElement(pttJackWidget.element);
    } else if (target === "ohis-ptt") {
      pulseTargetElement(ohisCard);
    } else if (target.startsWith("button-")) {
      const slot = target.slice("button-".length);
      const card = secMsgs.querySelector<HTMLElement>(`[data-msg-slot="${slot}"]`);
      pulseTargetElement(card || secMsgs);
    } else {
      pulseTargetElement(secJacks);
    }
  };

  const panel = createHardwarePanel(panelMount, {
    deviceModel: "pro",
    mode: "configurator",
    onSelect: focusTarget,
  });

  return {
    deviceModel: "pro",
    focusTarget,
    update(ctx) {
      latestCtx = ctx;
      const s = ctx.effective.settings;
      const m = ctx.effective.mappings;
      const mode = s.mode || "b";

      // 1. Live-annotated Pro chassis
      const modeLabel = KEYER_MODES.find((k) => k.id === mode)?.oledLabel ?? mode;
      const knobPos = (s.wpm - s.wpmmin) / Math.max(1, s.wpmmax - s.wpmmin);
      const msgLeds: Record<string, string> = {};
      const btnLabels: Record<string, string> = {};
      for (const slot of MESSAGE_SLOTS) {
        const txt = (ctx.effective.messages[slot] || "").trim();
        msgLeds[slot] = txt ? "blue" : "off";
        const act = m[`button-${slot}`] || "none";
        if (act === `msg${slot}`) {
          btnLabels[slot] = txt ? txt.slice(0, 7) + (txt.length > 7 ? "…" : "") : `Msg ${slot}`;
        } else {
          btnLabels[slot] = shortActionTag(act);
        }
      }

      const changedZones = new Set<string>();
      if (ctx.countGroupChanges({ settings: ["mode", "amemory", "swmsg", "wpm", "wordWpm", "wpmmin", "wpmmax", "weights"] }) > 0) changedZones.add("keyer");
      if (ctx.countGroupChanges({ settings: ["sidetone", "tone", "ramp", "volmode"] }) > 0) changedZones.add("audio");
      if (ctx.countGroupChanges({ mappings: ["paddle-tip", "paddle-ring", "paddle-sleeve"], settings: ["swap"] }) > 0) changedZones.add("paddle");
      if (ctx.countGroupChanges({ mappings: ["ptt-tip", "ptt-ring", "ptt-sleeve"], settings: ["pttkey", "pttlead", "ptthang", "breakin"] }) > 0) changedZones.add("ptt");
      if (ctx.isMappingChanged("ohis-ptt")) changedZones.add("ohis");
      if (ctx.countGroupChanges({ settings: ["led", "ledbrightness"] }) > 0) changedZones.add("leds");
      for (const slot of MESSAGE_SLOTS) {
        if (ctx.isMappingChanged(`button-${slot}`)) changedZones.add(`button-${slot}`);
        if (ctx.isMessageChanged(slot)) changedZones.add(`msg-${slot}`);
      }
      for (const kid of KNOB_INPUT_IDS) {
        if (ctx.isMappingChanged(kid)) changedZones.add(kid);
      }

      panel.update({
        oled: { topLeft: "HaliKey Pro", bottomLeft: modeLabel, right: String(s.wpm) },
        leds: {
          brightness: s.led ? (s.ledbrightness ?? 50) / 100 : 0,
          status: "off",
          msgs: msgLeds,
          ohisGreen: true,
          ohisYellow: false,
        },
        knobs: {
          "usb-knob": 0.72,
          "morse-knob": 0.55,
          "speed-knob": Math.max(0, Math.min(1, knobPos)),
        },
        annotations: {
          buttons: btnLabels,
          knobs: {
            "usb-knob": s.volmode === "all" ? "Master" : "RX Only",
            "morse-knob": s.volmode === "all" ? "Relative" : "Sidetone",
            "speed-knob": `${s.wpmmin}–${s.wpmmax}`,
          },
          ledLabel: s.led ? `${s.ledbrightness ?? 50}%` : "OFF",
          jacks: {
            paddle: `${shortActionTag(m["paddle-tip"])}/${shortActionTag(m["paddle-ring"])}`,
            ptt: `${shortActionTag(m["ptt-tip"])}${m["ptt-ring"] !== "none" ? "/" + shortActionTag(m["ptt-ring"]) : ""}`,
            paddleHazard: m["paddle-sleeve"] && m["paddle-sleeve"] !== "none",
            pttHazard: m["ptt-sleeve"] && m["ptt-sleeve"] !== "none",
          },
          changedZones,
        },
      });

      // 2. Nav pill diff counts
      const pillCounts: Record<string, number> = {
        "sec-pro-keyer": ctx.countGroupChanges({ settings: ["mode", "amemory", "swmsg", "wpm", "wordWpm", "wpmmin", "wpmmax", "weights"] }),
        "sec-pro-audio": ctx.countGroupChanges({ settings: ["volmode", "sidetone", "tone", "ramp"] }),
        "sec-pro-jacks": ctx.countGroupChanges({ mappings: ["paddle-tip", "paddle-ring", "paddle-sleeve", "ptt-tip", "ptt-ring", "ptt-sleeve", "ohis-ptt", ...KNOB_INPUT_IDS], settings: ["swap"] }),
        "sec-pro-messages": ctx.countGroupChanges({ messages: [...MESSAGE_SLOTS], mappings: ["button-1", "button-2", "button-3", "button-4"], settings: ["interrupt"] }),
        "sec-pro-ptt": ctx.countGroupChanges({ settings: ["pttkey", "pttlead", "ptthang", "breakin"] }),
        "sec-pro-leds": ctx.countGroupChanges({ settings: ["led", "ledbrightness", "menutimeout", "debounce", "timing", "debug"] }),
      };
      for (const [id, n] of Object.entries(pillCounts)) {
        const pill = navPills[id];
        if (!pill) continue;
        pill.count.hidden = n === 0;
        if (n > 0) pill.count.textContent = String(n);
        pill.a.classList.toggle("has-diff", n > 0);
      }

      // 3. Mode cards + conditional switches
      for (const item of modeButtons) {
        const active = item.id === mode;
        item.btn.classList.toggle("is-active", active);
        item.btn.setAttribute("aria-checked", String(active));
      }
      const modeChg = ctx.isSettingChanged("mode");
      modeBox.classList.toggle("is-omitted", !ctx.isSettingIncluded("mode"));
      modeBox.classList.toggle("is-changed", modeChg || ctx.isSettingChanged("amemory") || ctx.isSettingChanged("swmsg"));
      modeDiff.hidden = !modeChg;
      if (modeChg) modeDiff.textContent = `was ${ctx.deviceSettingLabel("mode")}`;
      modePartial.update(ctx);

      amemorySwitch.update(ctx);
      amemorySwitch.element.classList.toggle("is-dimmed", mode !== "a");
      swmsgSwitch.update(ctx);
      swmsgSwitch.element.classList.toggle("is-dimmed", mode !== "sw");

      speedWidget.update(ctx);

      // 4. Audio mixer & sidetone
      for (const item of volButtons) {
        const active = item.id === (s.volmode || "usb");
        item.btn.classList.toggle("is-active", active);
        item.btn.setAttribute("aria-checked", String(active));
      }
      const volChg = ctx.isSettingChanged("volmode");
      mixerBox.classList.toggle("is-omitted", !ctx.isSettingIncluded("volmode"));
      mixerBox.classList.toggle("is-changed", volChg);
      mixerDiff.hidden = !volChg;
      if (volChg) mixerDiff.textContent = `was ${ctx.deviceSettingLabel("volmode")}`;
      mixerPartial.update(ctx);

      sideSwitch.update(ctx);
      const sideOn = Boolean(s.sidetone);
      sideSwNote.hidden = !(mode === "sw" && sideOn);
      sideControls.classList.toggle("is-dimmed", !sideOn);

      const tone = s.tone ?? 600;
      if (document.activeElement !== toneSlider) toneSlider.value = String(Math.max(200, Math.min(1600, tone)));
      if (document.activeElement !== toneNum) toneNum.value = String(tone);
      const outsideOled = tone < 300 || tone > 1500;
      toneZoneHint.textContent = outsideOled
        ? `⚠ ${tone} Hz is outside the OLED menu range (300–1500 Hz) — valid via USB Serial, but editing Tone on the OLED will clamp it.`
        : "Within the 300–1500 Hz OLED menu range (Serial CLI accepts 10–4000 Hz).";
      toneZoneHint.className = outsideOled ? "small jack-inline-warn" : "small muted";
      const toneChg = ctx.isSettingChanged("tone");
      toneWrap.classList.toggle("is-changed", toneChg);
      toneDiff.hidden = !toneChg;
      if (toneChg) toneDiff.textContent = `was ${ctx.deviceSettingLabel("tone")}`;
      tonePartial.update(ctx);

      const ramp = s.ramp ?? 5;
      if (document.activeElement !== rampSlider) rampSlider.value = String(ramp);
      if (document.activeElement !== rampNum) rampNum.value = String(ramp);
      const slopeDx = Math.max(3, Math.min(26, Math.round((ramp / 20) * 26)));
      rampPath.setAttribute("d", `M4 22 L${4 + slopeDx} 5 L${80 - slopeDx} 5 L80 22`);
      const rampChg = ctx.isSettingChanged("ramp");
      rampWrap.classList.toggle("is-changed", rampChg);
      rampDiff.hidden = !rampChg;
      if (rampChg) rampDiff.textContent = `was ${ctx.deviceSettingLabel("ramp")}`;
      rampPartial.update(ctx);
      sideBox.classList.toggle("is-changed", ctx.countGroupChanges({ settings: ["sidetone", "tone", "ramp"] }) > 0);

      // 5. Jacks, OHIS, Knobs
      paddleJackWidget.update(ctx);
      pttJackWidget.update(ctx);

      if (document.activeElement !== ohisSelect) ohisSelect.value = m["ohis-ptt"] || "ptt";
      const ohisChg = ctx.isMappingChanged("ohis-ptt");
      ohisCard.classList.toggle("is-omitted", !ctx.isMappingIncluded("ohis-ptt"));
      ohisCard.classList.toggle("is-changed", ohisChg);
      ohisDiff.hidden = !ohisChg;
      if (ohisChg) ohisDiff.textContent = `was ${ctx.deviceMappingLabel("ohis-ptt")}`;
      ohisPartial.update(ctx);

      for (const kr of knobRows) {
        if (document.activeElement !== kr.sel) kr.sel.value = m[kr.id] || "none";
        const chg = ctx.isMappingChanged(kr.id);
        kr.box.classList.toggle("is-omitted", !ctx.isMappingIncluded(kr.id));
        kr.box.classList.toggle("is-changed", chg);
        kr.diff.hidden = !chg;
        if (chg) kr.diff.textContent = `was ${ctx.deviceMappingLabel(kr.id)}`;
        kr.partial.update(ctx);
      }
      const knobChanges = ctx.countGroupChanges({ mappings: [...KNOB_INPUT_IDS] });
      const knobNonDef = ctx.countGroupNonDefault({ mappings: [...KNOB_INPUT_IDS] });
      knobBadge.hidden = knobChanges === 0 && knobNonDef === 0;
      if (knobChanges > 0) {
        knobBadge.className = "badge badge-warn";
        knobBadge.textContent = `${knobChanges} modified`;
      } else if (knobNonDef > 0) {
        knobBadge.className = "badge";
        knobBadge.textContent = `${knobNonDef} remapped`;
      }

      // 6. Messages, PTT, LEDs, Advanced
      interruptSwitch.update(ctx);
      messagesWidget.update(ctx);
      pttTimingWidget.update(ctx);
      ledWidget.update(ctx);
      advDrawer.update(ctx);
    },
  };
}
