/**
 * Faithful interactive SVG hardware enclosures for:
 * - HaliKey Pro v3.0 (Top OLED + 4 buttons, Front knobs/LEDs/Paddles, Back CTIA/OHIS/USB-C/PTT)
 * - HaliKey MIDI+ (Compact black dongle with sky-blue silkscreen, USB-C, 3.5mm TRRS, single RGB LED)
 * - HaliKey MIDI (Compact black dongle with sky-blue silkscreen, USB-C, 3.5mm TRS, single RGB LED)
 */

const SVG_NS = "http://www.w3.org/2000/svg";

function el(doc, tag, attrs = {}, text: string | number = "") {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== "" && text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function bindSelect(node, handler) {
  node.addEventListener("click", handler);
  node.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handler();
    }
  });
}

function ledColorHex(color) {
  if (!color || color === "off") return "#1f2735";
  if (color === "blue") return "#38bdf8";
  if (color === "yellow") return "#facc15";
  if (color === "green") return "#22c55e";
  if (color === "red") return "#ef4444";
  if (color === "purple") return "#c084fc";
  return color;
}

function buildProPanel(doc, container, { mode, onSelect, onButtonPress }) {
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
  topSvg.append(el(doc, "rect", { x: 10, y: 12, width: 400, height: 238, rx: 14, fill: "#171b22", stroke: "#48566d", "stroke-width": 2 }));
  topSvg.append(el(doc, "rect", { x: 15, y: 17, width: 390, height: 228, rx: 10, fill: "#1d222b", stroke: "#2b3342", "stroke-width": 1 }));

  for (const [x, txt] of [[56, "PTT"], [130, "USB"], [250, "OHIS"], [354, "CTIA Headset"]]) {
    topSvg.append(el(doc, "text", { x, y: 34, fill: "#cbd5e1", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, txt));
  }

  topSvg.append(el(doc, "text", { x: 210, y: 74, fill: "#f1f5f9", "font-size": 31, "font-family": "var(--font-sans)", "font-weight": 700, "text-anchor": "middle", "letter-spacing": "0.02em" }, "HaliKey Pro v3.0"));
  topSvg.append(el(doc, "text", { x: 96, y: 102, fill: "#cbd5e1", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "electronics.halibut.com"));

  const fishGroup = el(doc, "g", { fill: "#d8e3f2", "font-family": "var(--font-mono)", "font-size": 13, "font-weight": 700, style: "font-variant-ligatures: none;" });
  fishGroup.append(el(doc, "text", { x: 52, y: 140 }, "o"));
  fishGroup.append(el(doc, "text", { x: 64, y: 148 }, "o"));
  fishGroup.append(el(doc, "text", { x: 58, y: 162 }, "o"));
  fishGroup.append(el(doc, "text", { x: 65, y: 173 }, "<><"));
  fishGroup.append(el(doc, "text", { x: 40, y: 185 }, "><>"));
  topSvg.append(fishGroup);

  const oledGroup = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "OLED display" });
  oledGroup.append(el(doc, "rect", { x: 182, y: 88, width: 170, height: 48, rx: 4, fill: "#050911", stroke: "#475569", "stroke-width": 1.6 }));
  oledGroup.append(el(doc, "rect", { x: 186, y: 92, width: 162, height: 40, rx: 2, fill: "#061426" }));
  const oledTopLeft = el(doc, "text", { x: 193, y: 108, fill: "#b8ebff", "font-size": 11.5, "font-family": "var(--font-mono)", "font-weight": 700 }, "HaliKey Pro");
  const oledBottomLeft = el(doc, "text", { x: 193, y: 125, fill: "#7dd3fc", "font-size": 11, "font-family": "var(--font-mono)", "font-weight": 600 }, "Iambic B");
  const oledRight = el(doc, "text", { x: 342, y: 123, fill: "#e0f6ff", "font-size": 24, "font-family": "var(--font-mono)", "font-weight": 700, "text-anchor": "end" }, "20");
  oledGroup.append(oledTopLeft, oledBottomLeft, oledRight);
  bindSelect(oledGroup, () => onSelect?.("keyer"));
  topSvg.append(oledGroup);

  topSvg.append(el(doc, "path", { d: "M172 152 V146 H204 M322 146 H354 V152", fill: "none", stroke: "#cbd5e1", "stroke-width": 1.4 }));
  topSvg.append(el(doc, "text", { x: 263, y: 150, fill: "#e2e8f0", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Menu: Hold 1+4"));

  const msgArrows = ["←", "↓", "↑", "→"];
  const buttonGroups: Record<string, any> = {};
  const buttonSubLabels: Record<string, any> = {};
  for (let i = 0; i < 4; i++) {
    const slot = String(i + 1);
    const inputId = `button-${slot}`;
    const cx = 172 + i * 60;
    const cy = 172;
    const g = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": `Msg ${slot} button (${msgArrows[i]})` });
    g.append(el(doc, "circle", { cx, cy, r: 17.5, fill: "#0e1522", stroke: "#38465d", "stroke-width": 1.2 }));
    const cap = el(doc, "circle", { cx, cy, r: 14, fill: "#4fc3f7", stroke: "#9be3ff", "stroke-width": 1.4 });
    g.append(cap);
    const titleTxt = el(doc, "text", { x: cx, y: 204, fill: "#e2e8f0", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, `Msg ${slot}`);
    const arrowTxt = el(doc, "text", { x: cx, y: 217, fill: "#94a3b8", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, msgArrows[i]);
    g.append(titleTxt, arrowTxt);
    buttonGroups[slot] = g;
    buttonSubLabels[slot] = titleTxt;

    if (mode === "simulator") {
      g.addEventListener("pointerdown", (e) => { e.preventDefault(); cap.setAttribute("fill", "#93e5ff"); onButtonPress?.(inputId, true); });
      const release = () => { cap.setAttribute("fill", "#4fc3f7"); onButtonPress?.(inputId, false); };
      g.addEventListener("pointerup", release);
      g.addEventListener("pointerleave", release);
      g.addEventListener("pointercancel", release);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onButtonPress?.(inputId, true); } });
      g.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onButtonPress?.(inputId, false); } });
    } else {
      bindSelect(g, () => onSelect?.(inputId));
    }
    topSvg.append(g);
  }

  topSvg.append(el(doc, "text", { x: 102, y: 228, fill: "#cbd5e1", "font-size": 9.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "Volume"));
  for (const [x, txt] of [[60, "USB"], [136, "Sidetone"], [265, "Paddles"], [350, "Speed"]]) {
    topSvg.append(el(doc, "text", { x, y: 240, fill: "#e2e8f0", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, txt));
  }
  topBox.append(topSvg);

  // --- FRONT & BACK STACK ---
  const sideStack = doc.createElement("div");
  sideStack.className = "hk-side-stack";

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

  const knobPointers = {};
  const knobTitleTexts: Record<string, any> = {};
  const knobSubTexts: Record<string, any> = {};
  const knobGroups: Record<string, any> = {};
  for (const k of [{ id: "usb-knob", label: "USB", cx: 56, cy: 70 }, { id: "morse-knob", label: "Morse", cx: 122, cy: 70 }, { id: "speed-knob", label: "Speed", cx: 286, cy: 70 }]) {
    const g = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": `${k.label} knob` });
    const titleEl = el(doc, "text", { x: k.cx, y: 28, fill: "#f1f5f9", "font-size": 12, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, k.label);
    const subEl = el(doc, "text", { x: k.cx, y: 41, fill: "#7dd3fc", "font-size": 8.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, "");
    g.append(titleEl, subEl);
    g.append(el(doc, "circle", { cx: k.cx, cy: k.cy, r: 21, fill: "#0c1017", stroke: "#52627b", "stroke-width": 1.5 }));
    g.append(el(doc, "circle", { cx: k.cx, cy: k.cy, r: 16, fill: "#232a36", stroke: "#697b96", "stroke-width": 1.2, "stroke-dasharray": "2 2" }));
    const ptr = el(doc, "line", { x1: k.cx, y1: k.cy, x2: k.cx, y2: k.cy - 13, stroke: "#4fc3f7", "stroke-width": 2.6, "stroke-linecap": "round" });
    g.append(ptr);
    bindSelect(g, () => onSelect?.(k.id));
    knobPointers[k.id] = { cx: k.cx, cy: k.cy, line: ptr };
    knobTitleTexts[k.id] = titleEl;
    knobSubTexts[k.id] = subEl;
    knobGroups[k.id] = g;
    frontSvg.append(g);
  }

  const ledsGroup = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "Front status and message LEDs" });
  ledsGroup.append(el(doc, "rect", { x: 151, y: 51, width: 64, height: 50, rx: 6, fill: "transparent" }));
  ledsGroup.append(el(doc, "text", { x: 175, y: 64, fill: "#e2e8f0", "font-size": 10, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Msgs"));
  ledsGroup.append(el(doc, "text", { x: 204, y: 64, fill: "#e2e8f0", "font-size": 10, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Tx"));
  const msgLedDots = {};
  for (let i = 0; i < 4; i++) {
    const slot = String(i + 1);
    const lx = 160 + i * 10;
    const dot = el(doc, "circle", { cx: lx, cy: 76, r: 3.4, fill: "#1f2735", stroke: "#475569", "stroke-width": 0.9 });
    ledsGroup.append(dot);
    ledsGroup.append(el(doc, "text", { x: lx, y: 89, fill: "#94a3b8", "font-size": 8.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, slot));
    msgLedDots[slot] = dot;
  }
  const txLedDot = el(doc, "circle", { cx: 204, cy: 76, r: 4.2, fill: "#1f2735", stroke: "#475569", "stroke-width": 1 });
  const ledReadout = el(doc, "text", { x: 184, y: 101, fill: "#7dd3fc", "font-size": 8, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 600 }, "");
  ledsGroup.append(txLedDot, ledReadout);
  bindSelect(ledsGroup, () => onSelect?.("leds"));
  frontSvg.append(ledsGroup);

  const padJack = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "Paddles 3.5mm TRRS socket" });
  padJack.append(el(doc, "text", { x: 235, y: 49, fill: "#f1f5f9", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Paddles"));
  padJack.append(el(doc, "circle", { cx: 235, cy: 72, r: 12.5, fill: "#0c1017", stroke: "#64748b", "stroke-width": 2 }));
  padJack.append(el(doc, "circle", { cx: 235, cy: 72, r: 6.5, fill: "#02050a" }));
  const padHazardBadge = el(doc, "g", { visibility: "hidden" });
  padHazardBadge.append(el(doc, "circle", { cx: 247, cy: 61, r: 6, fill: "#f59e0b" }));
  padHazardBadge.append(el(doc, "text", { x: 247, y: 64.5, fill: "#05080f", "font-size": 9, "font-family": "var(--font-mono)", "font-weight": 800, "text-anchor": "middle" }, "!"));
  padJack.append(padHazardBadge);
  const padSubLabel = el(doc, "text", { x: 235, y: 98, fill: "#7dd3fc", "font-size": 8, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "");
  padJack.append(padSubLabel);
  bindSelect(padJack, () => onSelect?.("paddle-tip"));
  frontSvg.append(padJack);
  frontBox.append(frontSvg);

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

  const ctiaG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "CTIA Headset 3.5mm TRRS socket" });
  ctiaG.append(el(doc, "text", { x: 52, y: 40, fill: "#f1f5f9", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "CTIA"));
  ctiaG.append(el(doc, "text", { x: 52, y: 52, fill: "#cbd5e1", "font-size": 9.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "Headset"));
  ctiaG.append(el(doc, "circle", { cx: 52, cy: 76, r: 12, fill: "#0c1017", stroke: "#64748b", "stroke-width": 2 }));
  ctiaG.append(el(doc, "circle", { cx: 52, cy: 76, r: 6, fill: "#02050a" }));
  bindSelect(ctiaG, () => onSelect?.("audio"));
  backSvg.append(ctiaG);

  const ohisG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "OHIS RJ45 headset port" });
  ohisG.append(el(doc, "rect", { x: 96, y: 24, width: 64, height: 54, rx: 3, fill: "#cbd5e1", stroke: "#64748b", "stroke-width": 1.5 }));
  ohisG.append(el(doc, "rect", { x: 104, y: 34, width: 48, height: 36, rx: 2, fill: "#0b0f18" }));
  const ohisYellowLed = el(doc, "rect", { x: 99, y: 27, width: 14, height: 6, rx: 1, fill: "#5a5320" });
  const ohisGreenLed = el(doc, "rect", { x: 143, y: 27, width: 14, height: 6, rx: 1, fill: "#22c55e" });
  ohisG.append(ohisYellowLed, ohisGreenLed);
  ohisG.append(el(doc, "text", { x: 128, y: 97, fill: "#f1f5f9", "font-size": 11.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "OHIS"));
  bindSelect(ohisG, () => onSelect?.("ohis-ptt"));
  backSvg.append(ohisG);

  const usbG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "Computer USB-C port" });
  usbG.append(el(doc, "text", { x: 222, y: 54, fill: "#f1f5f9", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "Computer"));
  usbG.append(el(doc, "rect", { x: 204, y: 67, width: 36, height: 14, rx: 7, fill: "#0b0f18", stroke: "#94a3b8", "stroke-width": 1.8 }));
  usbG.append(el(doc, "rect", { x: 211, y: 72.5, width: 22, height: 3, rx: 1.5, fill: "#64748b" }));
  bindSelect(usbG, () => onSelect?.("connection"));
  backSvg.append(usbG);

  const pttJack = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "PTT 3.5mm TRRS socket" });
  pttJack.append(el(doc, "text", { x: 290, y: 49, fill: "#f1f5f9", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "PTT"));
  pttJack.append(el(doc, "circle", { cx: 290, cy: 72, r: 12.5, fill: "#0c1017", stroke: "#64748b", "stroke-width": 2 }));
  pttJack.append(el(doc, "circle", { cx: 290, cy: 72, r: 6.5, fill: "#02050a" }));
  const pttHazardBadge = el(doc, "g", { visibility: "hidden" });
  pttHazardBadge.append(el(doc, "circle", { cx: 302, cy: 61, r: 6, fill: "#f59e0b" }));
  pttHazardBadge.append(el(doc, "text", { x: 302, y: 64.5, fill: "#05080f", "font-size": 9, "font-family": "var(--font-mono)", "font-weight": 800, "text-anchor": "middle" }, "!"));
  pttJack.append(pttHazardBadge);
  const pttSubLabel = el(doc, "text", { x: 290, y: 98, fill: "#7dd3fc", "font-size": 8, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "");
  pttJack.append(pttSubLabel);
  bindSelect(pttJack, () => onSelect?.("ptt-tip"));
  backSvg.append(pttJack);
  backBox.append(backSvg);

  sideStack.append(frontBox, backBox);
  viewsRow.append(topBox, sideStack);
  root.append(viewsRow);
  container.append(root);

  return {
    update({ oled, leds, knobs, annotations }: any = {}) {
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
          const info = knobPointers[id];
          if (!info) continue;
          const angleDeg = -135 + Math.max(0, Math.min(1, Number(val))) * 270;
          const rad = ((angleDeg - 90) * Math.PI) / 180;
          info.line.setAttribute("x2", (info.cx + Math.cos(rad) * 13).toFixed(1));
          info.line.setAttribute("y2", (info.cy + Math.sin(rad) * 13).toFixed(1));
        }
      }
      if (annotations) {
        if (annotations.buttons) {
          for (const slot of ["1", "2", "3", "4"]) {
            if (buttonSubLabels[slot] && annotations.buttons[slot] !== undefined) {
              buttonSubLabels[slot].textContent = annotations.buttons[slot];
            }
          }
        }
        if (annotations.knobs) {
          for (const id of ["usb-knob", "morse-knob", "speed-knob"]) {
            if (knobSubTexts[id] && annotations.knobs[id] !== undefined) {
              knobSubTexts[id].textContent = annotations.knobs[id];
            }
          }
        }
        if (annotations.ledLabel !== undefined) {
          ledReadout.textContent = annotations.ledLabel;
        }
        if (annotations.jacks) {
          if (annotations.jacks.paddle !== undefined) padSubLabel.textContent = annotations.jacks.paddle;
          if (annotations.jacks.ptt !== undefined) pttSubLabel.textContent = annotations.jacks.ptt;
          padHazardBadge.setAttribute("visibility", annotations.jacks.paddleHazard ? "visible" : "hidden");
          pttHazardBadge.setAttribute("visibility", annotations.jacks.pttHazard ? "visible" : "hidden");
        }
        if (annotations.changedZones instanceof Set) {
          const z = annotations.changedZones;
          oledGroup.classList.toggle("hk-has-diff", z.has("keyer"));
          ctiaG.classList.toggle("hk-has-diff", z.has("audio"));
          padJack.classList.toggle("hk-has-diff", z.has("paddle"));
          pttJack.classList.toggle("hk-has-diff", z.has("ptt"));
          ohisG.classList.toggle("hk-has-diff", z.has("ohis"));
          ledsGroup.classList.toggle("hk-has-diff", z.has("leds"));
          for (const slot of ["1", "2", "3", "4"]) {
            buttonGroups[slot].classList.toggle("hk-has-diff", z.has(`button-${slot}`) || z.has(`msg-${slot}`));
          }
          for (const id of ["usb-knob", "morse-knob", "speed-knob"]) {
            knobGroups[id].classList.toggle("hk-has-diff", z.has(id));
          }
        }
      }
    },
  };
}

function buildMidiDonglePanel(doc, container, { deviceModel, onSelect }) {
  const isPlus = deviceModel === "midi-plus";
  const label = isPlus ? "HaliKey MIDI+" : "HaliKey MIDI";
  const jackLabel = isPlus ? "3.5mm TRRS (Tip · Ring · Sleeve)" : "3.5mm TRS (Tip · Ring · Ground)";

  const root = doc.createElement("div");
  root.className = "hk-enclosure hk-dongle-enclosure";

  const box = doc.createElement("div");
  box.className = "hk-view-box";
  const cap = doc.createElement("div");
  cap.className = "hk-view-caption";
  cap.textContent = `${label} Compact Dongle (38.5 × 18.8 × 11.7 mm · RP2040)`;
  box.append(cap);

  const svg = el(doc, "svg", { viewBox: "0 0 560 200", class: "hk-svg", role: "img", "aria-label": `${label} hardware dongle` });

  // Ground shadow
  svg.append(el(doc, "ellipse", { cx: 282, cy: 158, rx: 148, ry: 12, fill: "#000", "fill-opacity": 0.42 }));

  // Left callout: USB-C on left end face
  const usbG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "USB-C computer port (left end)" });
  usbG.append(el(doc, "line", { x1: 96, y1: 94, x2: 142, y2: 94, stroke: "#64748b", "stroke-width": 1.6, "stroke-dasharray": "3 3" }));
  usbG.append(el(doc, "rect", { x: 24, y: 74, width: 72, height: 38, rx: 7, fill: "#161d2b", stroke: "#475569", "stroke-width": 1.4 }));
  usbG.append(el(doc, "rect", { x: 46, y: 86, width: 28, height: 14, rx: 7, fill: "#060910", stroke: "#94a3b8", "stroke-width": 1.5 }));
  usbG.append(el(doc, "text", { x: 60, y: 129, fill: "#cbd5e1", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "USB-C (left)"));
  usbG.append(el(doc, "text", { x: 60, y: 143, fill: "#7d93b3", "font-size": 9, "font-family": "var(--font-sans)", "text-anchor": "middle" }, "MIDI + Serial"));
  bindSelect(usbG, () => onSelect?.("connection"));
  svg.append(usbG);

  // Authentic 3/4 oblique all-black 2-piece 3D-printed clamshell block
  // Top oblique face (both halves black)
  svg.append(el(doc, "polygon", { points: "144,44 176,22 414,22 382,44", fill: "#282f3c", stroke: "#4c5a70", "stroke-width": 1.6, "stroke-linejoin": "round" }));
  svg.append(el(doc, "line", { x1: 160, y1: 33, x2: 398, y2: 33, stroke: "#0d1118", "stroke-width": 1.4 }));
  // Right end face (all black) with recessed 3.5mm jack
  const jackG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": jackLabel });
  jackG.append(el(doc, "polygon", { points: "382,44 414,22 414,126 382,148", fill: "#131720", stroke: "#475569", "stroke-width": 1.6, "stroke-linejoin": "round" }));
  jackG.append(el(doc, "line", { x1: 398, y1: 33, x2: 398, y2: 137, stroke: "#090c12", "stroke-width": 1.4 }));
  jackG.append(el(doc, "ellipse", { cx: 398, cy: 86, rx: 10.5, ry: 17.5, fill: "#2b3546", stroke: "#64748b", "stroke-width": 1.6 }));
  jackG.append(el(doc, "ellipse", { cx: 398, cy: 86, rx: 6.4, ry: 11.4, fill: "#04070d" }));
  jackG.append(el(doc, "line", { x1: 410, y1: 86, x2: 444, y2: 86, stroke: "#64748b", "stroke-width": 1.6, "stroke-dasharray": "3 3" }));
  jackG.append(el(doc, "text", { x: 496, y: 82, fill: "#e2e8f0", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, isPlus ? "3.5mm TRRS" : "3.5mm TRS"));
  jackG.append(el(doc, "text", { x: 496, y: 97, fill: "#7d93b3", "font-size": 9.5, "font-family": "var(--font-sans)", "text-anchor": "middle" }, isPlus ? "Tip · Ring · Sleeve" : "Tip · Ring · Gnd"));
  bindSelect(jackG, () => onSelect?.("paddle-tip"));
  svg.append(jackG);

  // Front matte-black textured face
  svg.append(el(doc, "rect", { x: 144, y: 44, width: 238, height: 104, rx: 8, fill: "#171c24", stroke: "#4c5a70", "stroke-width": 1.8 }));
  svg.append(el(doc, "rect", { x: 151, y: 51, width: 224, height: 90, rx: 5, fill: "none", stroke: "#ffffff", "stroke-opacity": 0.06, "stroke-width": 1.1 }));

  // Bold sky-blue 3D-printed front lettering
  svg.append(el(doc, "text", { x: 260, y: 90, fill: "#49b6ff", "font-size": 36, "font-family": "var(--font-sans)", "font-weight": 800, "text-anchor": "middle", "letter-spacing": "0.02em" }, "HaliKey"));
  svg.append(el(doc, "text", { x: 260, y: 128, fill: "#49b6ff", "font-size": 35, "font-family": "var(--font-sans)", "font-weight": 800, "text-anchor": "middle", "letter-spacing": "0.04em" }, isPlus ? "MIDI+" : "MIDI"));

  // Single RGB Status LED indicator (compact recessed glow window on upper-right)
  const ledG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "RGB Status LED" });
  const ledHalo = el(doc, "circle", { cx: 360, cy: 64, r: 14, fill: "#1f2735", "fill-opacity": 0.25 });
  const ledRing = el(doc, "circle", { cx: 360, cy: 64, r: 7.5, fill: "#0c1018", stroke: "#475569", "stroke-width": 1.3 });
  const ledDot = el(doc, "circle", { cx: 360, cy: 64, r: 5, fill: "#1f2735" });
  ledG.append(ledHalo, ledRing, ledDot);
  const ledLabelText = el(doc, "text", { x: 360, y: 82, fill: "#94a3b8", "font-size": 8, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "LED");
  ledG.append(ledLabelText);
  bindSelect(ledG, () => onSelect?.("leds"));
  svg.append(ledG);

  // LED color legend along bottom
  const legendText = el(doc, "text", { x: 280, y: 184, fill: "#9fb2cc", "font-size": 10, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "LED: Red=Left · Green=Right · Blue=PTT · Yellow=Both/Msg · Purple=Saved");
  svg.append(legendText);

  box.append(svg);
  root.append(box);
  container.append(root);

  return {
    update({ leds, annotations }: any = {}) {
      if (leds) {
        const hex = ledColorHex(leds.status);
        const isOff = !leds.status || leds.status === "off";
        const op = isOff ? 1 : Math.max(0.35, leds.brightness);
        ledDot.setAttribute("fill", hex);
        ledDot.setAttribute("fill-opacity", String(op));
        ledHalo.setAttribute("fill", isOff ? "#1f2735" : hex);
        ledHalo.setAttribute("fill-opacity", isOff ? "0" : String(0.32 * op));
      }
      if (annotations?.ledLabel !== undefined) {
        ledLabelText.textContent = annotations.ledLabel;
      }
    },
  };
}

function buildSerialDonglePanel(doc, container, { onSelect }) {
  const root = doc.createElement("div");
  root.className = "hk-enclosure hk-dongle-enclosure";

  const box = doc.createElement("div");
  box.className = "hk-view-box";
  const cap = doc.createElement("div");
  cap.className = "hk-view-caption";
  cap.textContent = "HaliKey Serial (Half-Black / Half-Blue Case · FTDI Hardware Flow Control · No Firmware)";
  box.append(cap);

  const svg = el(doc, "svg", { viewBox: "0 0 560 200", class: "hk-svg", role: "img", "aria-label": "HaliKey Serial hardware dongle" });

  // Ground shadow
  svg.append(el(doc, "ellipse", { cx: 282, cy: 158, rx: 148, ry: 12, fill: "#000", "fill-opacity": 0.42 }));

  // Left callout: USB-C on left end face
  const usbG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "USB-C FTDI Serial port (left end)" });
  usbG.append(el(doc, "line", { x1: 96, y1: 94, x2: 142, y2: 94, stroke: "#64748b", "stroke-width": 1.6, "stroke-dasharray": "3 3" }));
  usbG.append(el(doc, "rect", { x: 24, y: 74, width: 72, height: 38, rx: 7, fill: "#161d2b", stroke: "#475569", "stroke-width": 1.4 }));
  usbG.append(el(doc, "rect", { x: 46, y: 86, width: 28, height: 14, rx: 7, fill: "#060910", stroke: "#94a3b8", "stroke-width": 1.5 }));
  usbG.append(el(doc, "text", { x: 60, y: 129, fill: "#cbd5e1", "font-size": 10.5, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "USB-C (left)"));
  usbG.append(el(doc, "text", { x: 60, y: 143, fill: "#7d93b3", "font-size": 9, "font-family": "var(--font-sans)", "text-anchor": "middle" }, "FTDI COM Port"));
  bindSelect(usbG, () => onSelect?.("serial-software"));
  svg.append(usbG);

  // Authentic 3/4 oblique half-black (front) / half-sky-blue (back) clamshell block
  // Top oblique face: back half sky-blue, front half matte black
  svg.append(el(doc, "polygon", { points: "160,33 176,22 414,22 398,33", fill: "#5ec4ff", stroke: "#7dd3fc", "stroke-width": 1.3, "stroke-linejoin": "round" }));
  svg.append(el(doc, "polygon", { points: "144,44 160,33 398,33 382,44", fill: "#282f3c", stroke: "#4c5a70", "stroke-width": 1.4, "stroke-linejoin": "round" }));

  // Right end face: front half black, back half sky-blue, with recessed 3.5mm TRS jack on the split seam
  const jackG = el(doc, "g", { class: "hk-clickable", tabindex: 0, role: "button", "aria-label": "3.5mm TRS socket (Tip CTS, Ring DSR/DCD)" });
  jackG.append(el(doc, "polygon", { points: "398,33 414,22 414,126 398,137", fill: "#38a9f2", stroke: "#7dd3fc", "stroke-width": 1.3, "stroke-linejoin": "round" }));
  jackG.append(el(doc, "polygon", { points: "382,44 398,33 398,137 382,148", fill: "#131720", stroke: "#475569", "stroke-width": 1.4, "stroke-linejoin": "round" }));
  jackG.append(el(doc, "ellipse", { cx: 398, cy: 86, rx: 10.5, ry: 17.5, fill: "#1f2633", stroke: "#0f172a", "stroke-width": 1.8 }));
  jackG.append(el(doc, "ellipse", { cx: 398, cy: 86, rx: 6.4, ry: 11.4, fill: "#04070d" }));
  jackG.append(el(doc, "line", { x1: 410, y1: 86, x2: 444, y2: 86, stroke: "#64748b", "stroke-width": 1.6, "stroke-dasharray": "3 3" }));
  jackG.append(el(doc, "text", { x: 496, y: 82, fill: "#e2e8f0", "font-size": 11, "font-family": "var(--font-mono)", "text-anchor": "middle", "font-weight": 700 }, "3.5mm TRS"));
  jackG.append(el(doc, "text", { x: 496, y: 97, fill: "#7d93b3", "font-size": 9.5, "font-family": "var(--font-sans)", "text-anchor": "middle" }, "Tip: CTS · Ring: DSR/DCD"));
  bindSelect(jackG, () => onSelect?.("serial-wiring"));
  svg.append(jackG);

  // Front matte-black face
  svg.append(el(doc, "rect", { x: 144, y: 44, width: 238, height: 104, rx: 8, fill: "#171c24", stroke: "#4c5a70", "stroke-width": 1.8 }));
  svg.append(el(doc, "rect", { x: 151, y: 51, width: 224, height: 90, rx: 5, fill: "none", stroke: "#ffffff", "stroke-opacity": 0.06, "stroke-width": 1.1 }));

  // Bold sky-blue 3D-printed front lettering
  svg.append(el(doc, "text", { x: 263, y: 90, fill: "#49b6ff", "font-size": 36, "font-family": "var(--font-sans)", "font-weight": 800, "text-anchor": "middle", "letter-spacing": "0.02em" }, "HaliKey"));
  svg.append(el(doc, "text", { x: 263, y: 128, fill: "#49b6ff", "font-size": 35, "font-family": "var(--font-sans)", "font-weight": 800, "text-anchor": "middle", "letter-spacing": "0.03em" }, "Serial"));

  // Signal legend along bottom
  svg.append(el(doc, "text", { x: 280, y: 184, fill: "#9fb2cc", "font-size": 10, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "RS-232 Flow Control: Tip → CTS (Left / PTT) · Ring → DSR & DCD (Right) · Sleeve → Ground"));

  box.append(svg);
  root.append(box);
  container.append(root);

  return {
    update() {},
  };
}

export function createHardwarePanel(container, { deviceModel = "pro", mode = "configurator", onSelect = null, onButtonPress = null } = {}) {
  const doc = container.ownerDocument;
  container.textContent = "";
  if (deviceModel === "pro") {
    return buildProPanel(doc, container, { mode, onSelect, onButtonPress });
  }
  if (deviceModel === "serial") {
    return buildSerialDonglePanel(doc, container, { onSelect });
  }
  return buildMidiDonglePanel(doc, container, { deviceModel, onSelect });
}
