/**
 * Faithful interactive SVG enclosure of the Halibut Electronics HaliKey Pro v3.0
 * (Top, Front, and Back views).
 *
 * Used in both the Configurator (click a button/jack/knob to focus its setting)
 * and the Simulator (live OLED display, pressable Msg 1–4 buttons, RGB LEDs,
 * and rotatable knob pointers).
 */

const SVG_NS = "http://www.w3.org/2000/svg";

function el(doc, tag, attrs = {}, text = "") {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text) node.textContent = text;
  return node;
}

function ledColorHex(color) {
  if (!color || color === "off") return "#1f2735";
  if (color === "blue") return "#38bdf8";
  if (color === "yellow") return "#facc15";
  if (color === "green") return "#22c55e";
  if (color === "red") return "#ef4444";
  if (color === "purple") return "#c084fc";
  return color; // rgb(...)
}

export function createHardwarePanel(container, { mode = "configurator", onSelect = null, onButtonPress = null } = {}) {
  const doc = container.ownerDocument;
  container.textContent = "";

  const root = doc.createElement("div");
  root.className = "hk-enclosure";

  const viewsRow = doc.createElement("div");
  viewsRow.className = "hk-views-row";

  // --- TOP VIEW ---
  const topBox = doc.createElement("div");
  topBox.className = "hk-view-box";
  const topCap = doc.createElement("div");
  topCap.className = "hk-view-caption";
  topCap.textContent = "Top View · OLED & Message / Menu Buttons";
  topBox.append(topCap);

  const topSvg = el(doc, "svg", { viewBox: "0 0 420 265", class: "hk-svg", role: "img", "aria-label": "HaliKey Pro v3.0 top view" });
  // Anodized black aluminum body
  topSvg.append(el(doc, "rect", { x: 10, y: 12, width: 400, height: 238, rx: 14, fill: "#171b22", stroke: "#48566d", "stroke-width": 2 }));
  topSvg.append(el(doc, "rect", { x: 15, y: 17, width: 390, height: 228, rx: 10, fill: "#1d222b", stroke: "#2b3342", "stroke-width": 1 }));

  // Top edge legends (corresponding to back panel ports)
  for (const [x, txt] of [[56, "PTT"], [130, "USB"], [250, "OHIS"], [354, "CTIA Headset"]]) {
    topSvg.append(el(doc, "text", { x, y: 34, fill: "#cbd5e1", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, txt));
  }

  // Main Silkscreen Title
  topSvg.append(el(doc, "text", { x: 210, y: 74, fill: "#f1f5f9", "font-size": 31, "font-family": "var(--font-sans)", "font-weight": 700, "text-anchor": "middle", "letter-spacing": "0.02em" }, "HaliKey Pro v3.0"));
  topSvg.append(el(doc, "text", { x: 96, y: 102, fill: "#cbd5e1", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "electronics.halibut.com"));

  // Halibut fish-and-bubbles ASCII/vector motif on lower-left
  const fishGroup = el(doc, "g", { fill: "#d8e3f2", "font-family": "var(--font-mono)", "font-size": 13, "font-weight": 700, style: "font-variant-ligatures: none;" });
  fishGroup.append(el(doc, "text", { x: 52, y: 140 }, "o"));
  fishGroup.append(el(doc, "text", { x: 64, y: 148 }, "o"));
  fishGroup.append(el(doc, "text", { x: 58, y: 162 }, "o"));
  fishGroup.append(el(doc, "text", { x: 65, y: 173 }, "<><"));
  fishGroup.append(el(doc, "text", { x: 40, y: 185 }, "><>"));
  topSvg.append(fishGroup);

  // OLED Display bezel & glass
  const oledGroup = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "OLED display" });
  oledGroup.append(el(doc, "rect", { x: 182, y: 88, width: 170, height: 48, rx: 4, fill: "#050911", stroke: "#475569", "stroke-width": 1.6 }));
  oledGroup.append(el(doc, "rect", { x: 186, y: 92, width: 162, height: 40, rx: 2, fill: "#061426" }));
  const oledTopLeft = el(doc, "text", { x: 193, y: 108, fill: "#b8ebff", "font-size": 11.5, "font-family": "var(--font-mono)", "font-weight": 700 }, "HaliKey Pro");
  const oledBottomLeft = el(doc, "text", { x: 193, y: 125, fill: "#7dd3fc", "font-size": 11, "font-family": "var(--font-mono)", "font-weight": 600 }, "Iambic B");
  const oledRight = el(doc, "text", { x: 342, y: 123, fill: "#e0f6ff", "font-size": 24, "font-family": "var(--font-mono)", "font-weight": 700, "text-anchor": "end" }, "20");
  oledGroup.append(oledTopLeft, oledBottomLeft, oledRight);
  oledGroup.addEventListener("click", () => onSelect?.("keyer"));
  topSvg.append(oledGroup);

  // Menu: Hold 1+4 legend + bracket
  topSvg.append(el(doc, "path", { d: "M172 152 V146 H204 M322 146 H354 V152", fill: "none", stroke: "#cbd5e1", "stroke-width": 1.4 }));
  topSvg.append(el(doc, "text", { x: 263, y: 150, fill: "#e2e8f0", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Menu: Hold 1+4"));

  // 4 Backlit sky-blue pushbuttons (Msg 1..4)
  const msgButtons = {};
  const msgArrows = ["←", "↓", "↑", "→"];
  for (let i = 0; i < 4; i++) {
    const slot = String(i + 1);
    const inputId = `button-${slot}`;
    const cx = 172 + i * 60;
    const cy = 172;
    const g = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": `Msg ${slot} button (${msgArrows[i]})` });
    g.append(el(doc, "circle", { cx, cy, r: 17.5, fill: "#0e1522", stroke: "#38465d", "stroke-width": 1.2 }));
    const cap = el(doc, "circle", { cx, cy, r: 14, fill: "#4fc3f7", stroke: "#9be3ff", "stroke-width": 1.4 });
    g.append(cap);
    g.append(el(doc, "text", { x: cx, y: 204, fill: "#e2e8f0", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, `Msg ${slot}`));
    g.append(el(doc, "text", { x: cx, y: 218, fill: "#cbd5e1", "font-size": 12.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, msgArrows[i]));

    if (mode === "simulator") {
      g.addEventListener("pointerdown", (e) => { e.preventDefault(); cap.setAttribute("fill", "#93e5ff"); onButtonPress?.(inputId, true); });
      const release = () => { cap.setAttribute("fill", "#4fc3f7"); onButtonPress?.(inputId, false); };
      g.addEventListener("pointerup", release);
      g.addEventListener("pointerleave", release);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onButtonPress?.(inputId, true); } });
      g.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onButtonPress?.(inputId, false); } });
    } else {
      g.addEventListener("click", () => onSelect?.(inputId));
    }

    msgButtons[slot] = { group: g, cap };
    topSvg.append(g);
  }

  // Bottom edge legends (corresponding to front panel)
  topSvg.append(el(doc, "text", { x: 102, y: 228, fill: "#cbd5e1", "font-size": 9.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "Volume"));
  for (const [x, txt] of [[60, "USB"], [136, "Sidetone"], [265, "Paddles"], [350, "Speed"]]) {
    topSvg.append(el(doc, "text", { x, y: 240, fill: "#e2e8f0", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, txt));
  }

  topBox.append(topSvg);

  // --- FRONT & BACK STACK ---
  const sideStack = doc.createElement("div");
  sideStack.className = "hk-side-stack";

  // Front Panel
  const frontBox = doc.createElement("div");
  frontBox.className = "hk-view-box";
  const frontCap = doc.createElement("div");
  frontCap.className = "hk-view-caption";
  frontCap.textContent = "Front Panel · Knobs, LEDs & Paddles";
  frontBox.append(frontCap);

  const frontSvg = el(doc, "svg", { viewBox: "0 0 340 120", class: "hk-svg", role: "img", "aria-label": "HaliKey Pro v3.0 front panel" });
  frontSvg.append(el(doc, "rect", { x: 8, y: 8, width: 324, height: 104, rx: 12, fill: "#171b22", stroke: "#48566d", "stroke-width": 2 }));
  for (const [cx, cy] of [[20, 20], [320, 20], [20, 100], [320, 100]]) {
    frontSvg.append(el(doc, "circle", { cx, cy, r: 4.5, fill: "#0e1218", stroke: "#58677f", "stroke-width": 1.2 }));
  }

  // Knobs helper
  const knobPointers = {};
  const knobConfigs = [
    { id: "usb-knob", label: "USB", cx: 56, cy: 70 },
    { id: "morse-knob", label: "Morse", cx: 122, cy: 70 },
    { id: "speed-knob", label: "Speed", cx: 286, cy: 70 },
  ];
  for (const k of knobConfigs) {
    const g = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": `${k.label} knob` });
    g.append(el(doc, "text", { x: k.cx, y: 34, fill: "#f1f5f9", "font-size": 12.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, k.label));
    g.append(el(doc, "circle", { cx: k.cx, cy: k.cy, r: 21, fill: "#0c1017", stroke: "#52627b", "stroke-width": 1.5 }));
    g.append(el(doc, "circle", { cx: k.cx, cy: k.cy, r: 16, fill: "#232a36", stroke: "#697b96", "stroke-width": 1.2, "stroke-dasharray": "2 2" }));
    const ptr = el(doc, "line", { x1: k.cx, y1: k.cy, x2: k.cx, y2: k.cy - 13, stroke: "#4fc3f7", "stroke-width": 2.6, "stroke-linecap": "round" });
    g.append(ptr);
    g.addEventListener("click", () => onSelect?.(k.id));
    knobPointers[k.id] = { cx: k.cx, cy: k.cy, line: ptr };
    frontSvg.append(g);
  }

  // Msgs 1..4 LEDs + Tx Status LED
  frontSvg.append(el(doc, "text", { x: 175, y: 66, fill: "#e2e8f0", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Msgs"));
  frontSvg.append(el(doc, "text", { x: 204, y: 66, fill: "#e2e8f0", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Tx"));
  const msgLedDots = {};
  for (let i = 0; i < 4; i++) {
    const slot = String(i + 1);
    const lx = 160 + i * 10;
    const dot = el(doc, "circle", { cx: lx, cy: 76, r: 3.4, fill: "#1f2735", stroke: "#475569", "stroke-width": 0.9 });
    frontSvg.append(dot);
    frontSvg.append(el(doc, "text", { x: lx, y: 90, fill: "#94a3b8", "font-size": 8.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, slot));
    msgLedDots[slot] = dot;
  }
  const txLedDot = el(doc, "circle", { cx: 204, cy: 76, r: 4.2, fill: "#1f2735", stroke: "#475569", "stroke-width": 1 });
  frontSvg.append(txLedDot);

  // Paddles 3.5mm TRRS Jack
  const padJack = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "Paddles 3.5mm TRRS socket" });
  padJack.append(el(doc, "text", { x: 235, y: 51, fill: "#f1f5f9", "font-size": 11.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Paddles"));
  padJack.append(el(doc, "circle", { cx: 235, cy: 74, r: 12.5, fill: "#0c1017", stroke: "#64748b", "stroke-width": 2 }));
  padJack.append(el(doc, "circle", { cx: 235, cy: 74, r: 6.5, fill: "#02050a" }));
  padJack.addEventListener("click", () => onSelect?.("paddle-tip"));
  frontSvg.append(padJack);

  frontBox.append(frontSvg);

  // Back Panel
  const backBox = doc.createElement("div");
  backBox.className = "hk-view-box";
  const backCap = doc.createElement("div");
  backCap.className = "hk-view-caption";
  backCap.textContent = "Back Panel · Headsets, USB-C & PTT";
  backBox.append(backCap);

  const backSvg = el(doc, "svg", { viewBox: "0 0 340 120", class: "hk-svg", role: "img", "aria-label": "HaliKey Pro v3.0 back panel" });
  backSvg.append(el(doc, "rect", { x: 8, y: 8, width: 324, height: 104, rx: 12, fill: "#171b22", stroke: "#48566d", "stroke-width": 2 }));
  for (const [cx, cy] of [[20, 20], [320, 20], [20, 100], [320, 100]]) {
    backSvg.append(el(doc, "circle", { cx, cy, r: 4.5, fill: "#0e1218", stroke: "#58677f", "stroke-width": 1.2 }));
  }

  // CTIA Headset
  const ctiaG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "CTIA Headset 3.5mm TRRS socket" });
  ctiaG.append(el(doc, "text", { x: 52, y: 40, fill: "#f1f5f9", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "CTIA"));
  ctiaG.append(el(doc, "text", { x: 52, y: 52, fill: "#cbd5e1", "font-size": 9.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "Headset"));
  ctiaG.append(el(doc, "circle", { cx: 52, cy: 76, r: 12, fill: "#0c1017", stroke: "#64748b", "stroke-width": 2 }));
  ctiaG.append(el(doc, "circle", { cx: 52, cy: 76, r: 6, fill: "#02050a" }));
  ctiaG.addEventListener("click", () => onSelect?.("audio"));
  backSvg.append(ctiaG);

  // OHIS RJ45 + Yellow/Green LEDs
  const ohisG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "OHIS RJ45 headset port" });
  ohisG.append(el(doc, "rect", { x: 96, y: 24, width: 64, height: 54, rx: 3, fill: "#cbd5e1", stroke: "#64748b", "stroke-width": 1.5 }));
  ohisG.append(el(doc, "rect", { x: 104, y: 34, width: 48, height: 36, rx: 2, fill: "#0b0f18" }));
  const ohisYellowLed = el(doc, "rect", { x: 99, y: 27, width: 14, height: 6, rx: 1, fill: "#5a5320" });
  const ohisGreenLed = el(doc, "rect", { x: 143, y: 27, width: 14, height: 6, rx: 1, fill: "#22c55e" });
  ohisG.append(ohisYellowLed, ohisGreenLed);
  ohisG.append(el(doc, "text", { x: 128, y: 97, fill: "#f1f5f9", "font-size": 11.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "OHIS"));
  ohisG.addEventListener("click", () => onSelect?.("ohis-ptt"));
  backSvg.append(ohisG);

  // Computer USB-C
  const usbG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "Computer USB-C port" });
  usbG.append(el(doc, "text", { x: 222, y: 54, fill: "#f1f5f9", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Computer"));
  usbG.append(el(doc, "rect", { x: 204, y: 67, width: 36, height: 14, rx: 7, fill: "#0b0f18", stroke: "#94a3b8", "stroke-width": 1.8 }));
  usbG.append(el(doc, "rect", { x: 211, y: 72.5, width: 22, height: 3, rx: 1.5, fill: "#64748b" }));
  usbG.addEventListener("click", () => onSelect?.("connection"));
  backSvg.append(usbG);

  // PTT 3.5mm TRRS Jack
  const pttJack = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "PTT 3.5mm TRRS socket" });
  pttJack.append(el(doc, "text", { x: 290, y: 54, fill: "#f1f5f9", "font-size": 11.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "PTT"));
  pttJack.append(el(doc, "circle", { cx: 290, cy: 74, r: 12.5, fill: "#0c1017", stroke: "#64748b", "stroke-width": 2 }));
  pttJack.append(el(doc, "circle", { cx: 290, cy: 74, r: 6.5, fill: "#02050a" }));
  pttJack.addEventListener("click", () => onSelect?.("ptt-tip"));
  backSvg.append(pttJack);

  backBox.append(backSvg);

  sideStack.append(frontBox, backBox);
  viewsRow.append(topBox, sideStack);
  root.append(viewsRow);
  container.append(root);

  function setKnobAngle(knobId, normalized) {
    const info = knobPointers[knobId];
    if (!info) return;
    // Sweep from -135 deg (CCW) to +135 deg (CW)
    const angleDeg = -135 + Math.max(0, Math.min(1, normalized)) * 270;
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    info.line.setAttribute("x2", (info.cx + Math.cos(rad) * 13).toFixed(1));
    info.line.setAttribute("y2", (info.cy + Math.sin(rad) * 13).toFixed(1));
  }

  function update({ oled, leds, knobs }) {
    if (oled) {
      oledTopLeft.textContent = oled.topLeft ?? "HaliKey Pro";
      oledBottomLeft.textContent = oled.bottomLeft ?? "Iambic B";
      oledRight.textContent = oled.right ?? "20";
      oledRight.setAttribute("font-size", String(oled.right ?? "").length > 3 ? "13" : "24");
    }
    if (leds) {
      const opacity = leds.brightness > 0 ? Math.max(0.35, leds.brightness) : 1;
      txLedDot.setAttribute("fill", ledColorHex(leds.status));
      txLedDot.setAttribute("fill-opacity", leds.status === "off" ? "1" : String(opacity));
      for (const slot of ["1", "2", "3", "4"]) {
        const c = leds.msgs?.[slot] ?? "off";
        msgLedDots[slot].setAttribute("fill", ledColorHex(c));
        msgLedDots[slot].setAttribute("fill-opacity", c === "off" ? "1" : String(opacity));
      }
      ohisGreenLed.setAttribute("fill", leds.ohisGreen ? "#22c55e" : "#1c3324");
      ohisYellowLed.setAttribute("fill", leds.ohisYellow ? "#facc15" : "#4a4319");
    }
    if (knobs) {
      for (const [id, val] of Object.entries(knobs)) {
        setKnobAngle(id, val);
      }
    }
  }

  return { update };
}
