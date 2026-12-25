/**
 * Dynamic 3.5mm TRS / TRRS & CTIA Headset Splitter wiring diagrams.
 * Adapts automatically to HaliKey Pro (2 TRRS sockets), HaliKey MIDI+ (1 TRRS
 * socket), and HaliKey MIDI (1 TRS socket with optional /ptttip).
 */

import { formatActionLabel } from "./model.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

function el(doc, tag, attrs = {}, text: string | number = "") {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== "" && text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function drawTrrsSocketDiagram(doc, title, mappings, prefix) {
  const tip = mappings[`${prefix}-tip`] || "none";
  const ring = mappings[`${prefix}-ring`] || "none";
  const sleeve = mappings[`${prefix}-sleeve`] || "none";
  const usesSplitter = sleeve !== "none";

  const svg = el(doc, "svg", { viewBox: "0 0 388 156", class: "hk-svg", role: "img", "aria-label": `${title} TRRS pinout` });
  svg.append(el(doc, "rect", { x: 1, y: 1, width: 386, height: 154, rx: 8, fill: "#0c1324", stroke: "#283a5e" }));
  svg.append(el(doc, "text", { x: 14, y: 22, fill: "#e2eeff", "font-size": 12, "font-family": "var(--font-sans)", "font-weight": 800 }, title));

  const plugBadge = usesSplitter ? "Use TRRS / CTIA Splitter" : (ring !== "none" ? "TRS or TRRS OK" : "TS, TRS, or TRRS OK");
  svg.append(el(doc, "rect", { x: 220, y: 8, width: 156, height: 20, rx: 10, fill: usesSplitter ? "#3d2a09" : "#0e2d20", stroke: usesSplitter ? "#f59e0b" : "#00ad64" }));
  svg.append(el(doc, "text", { x: 298, y: 21.5, fill: usesSplitter ? "#fde68a" : "#86efac", "font-size": 9.5, "font-family": "var(--font-mono)", "font-weight": 700, "text-anchor": "middle" }, plugBadge));

  svg.append(el(doc, "polygon", { points: "16,80 28,70 40,70 40,90 28,90", fill: tip !== "none" ? "#38bdf8" : "#475569" }));
  svg.append(el(doc, "rect", { x: 40, y: 70, width: 4, height: 20, fill: "#05070d" }));
  svg.append(el(doc, "rect", { x: 44, y: 70, width: 22, height: 20, fill: ring !== "none" ? "#f472b6" : "#475569" }));
  svg.append(el(doc, "rect", { x: 66, y: 70, width: 4, height: 20, fill: "#05070d" }));
  svg.append(el(doc, "rect", { x: 70, y: 70, width: 22, height: 20, fill: "#94a3b8" }));
  svg.append(el(doc, "rect", { x: 92, y: 70, width: 4, height: 20, fill: "#05070d" }));
  svg.append(el(doc, "rect", { x: 96, y: 70, width: 26, height: 20, fill: sleeve !== "none" ? "#34d399" : "#475569" }));
  svg.append(el(doc, "rect", { x: 122, y: 64, width: 28, height: 32, rx: 4, fill: "#1e293b", stroke: "#64748b" }));
  svg.append(el(doc, "text", { x: 136, y: 83, fill: "#cbd5e1", "font-size": 8.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "TRRS"));

  for (const [x, l] of [[29, "T"], [55, "R1"], [81, "R2"], [109, "S"]]) {
    svg.append(el(doc, "text", { x, y: 83.5, fill: "#05080f", "font-size": 9, "font-family": "var(--font-mono)", "font-weight": 800, "text-anchor": "middle" }, l));
  }

  const rows = [
    { y: 46, color: "#38bdf8", pin: "Tip", splitter: "Headphones Tip", text: formatActionLabel(`${prefix}-tip`, tip), active: tip !== "none" },
    { y: 73, color: "#f472b6", pin: "Ring 1", splitter: "Headphones Ring", text: formatActionLabel(`${prefix}-ring`, ring), active: ring !== "none" },
    { y: 100, color: "#94a3b8", pin: "Ring 2", splitter: "Common Ground", text: "Common Ground (all 3)", active: true },
    { y: 127, color: "#34d399", pin: "Sleeve", splitter: "Microphone Tip", text: formatActionLabel(`${prefix}-sleeve`, sleeve), active: sleeve !== "none" },
  ];

  for (const r of rows) {
    svg.append(el(doc, "circle", { cx: 168, cy: r.y - 3, r: 4, fill: r.active ? r.color : "#334155" }));
    svg.append(el(doc, "text", { x: 178, y: r.y, fill: r.active ? "#f1f5f9" : "#64748b", "font-size": 10.5, "font-family": "var(--font-mono)", "font-weight": 700 }, `${r.pin}: ${r.text}`));
    svg.append(el(doc, "text", { x: 178, y: r.y + 11.5, fill: "#7d93b3", "font-size": 8.5, "font-family": "var(--font-sans)" }, `CTIA splitter → ${r.splitter}`));
  }

  return svg;
}

function drawMidiTrsDiagram(doc, mappings, pttTipOn) {
  const tip = mappings["paddle-tip"] || "none";
  const ring = mappings["paddle-ring"] || "none";

  const svg = el(doc, "svg", { viewBox: "0 0 388 142", class: "hk-svg", role: "img", "aria-label": "HaliKey MIDI 3.5mm TRS pinout" });
  svg.append(el(doc, "rect", { x: 1, y: 1, width: 386, height: 140, rx: 8, fill: "#0c1324", stroke: "#283a5e" }));
  svg.append(el(doc, "text", { x: 14, y: 22, fill: "#e2eeff", "font-size": 12, "font-family": "var(--font-sans)", "font-weight": 800 }, "3.5mm TRS Socket (HaliKey MIDI)"));

  svg.append(el(doc, "rect", { x: 244, y: 8, width: 132, height: 20, rx: 10, fill: "#0e2d20", stroke: "#00ad64" }));
  svg.append(el(doc, "text", { x: 310, y: 21.5, fill: "#86efac", "font-size": 9.5, "font-family": "var(--font-mono)", "font-weight": 700, "text-anchor": "middle" }, "Standard 3.5mm TRS"));

  // TRS silhouette
  svg.append(el(doc, "polygon", { points: "16,78 28,68 44,68 44,88 28,88", fill: tip !== "none" ? "#38bdf8" : "#475569" }));
  svg.append(el(doc, "rect", { x: 44, y: 68, width: 4, height: 20, fill: "#05070d" }));
  svg.append(el(doc, "rect", { x: 48, y: 68, width: 28, height: 20, fill: ring !== "none" ? "#f472b6" : "#475569" }));
  svg.append(el(doc, "rect", { x: 76, y: 68, width: 4, height: 20, fill: "#05070d" }));
  svg.append(el(doc, "rect", { x: 80, y: 68, width: 36, height: 20, fill: "#94a3b8" }));
  svg.append(el(doc, "rect", { x: 116, y: 62, width: 28, height: 32, rx: 4, fill: "#1e293b", stroke: "#64748b" }));
  svg.append(el(doc, "text", { x: 130, y: 81, fill: "#cbd5e1", "font-size": 8.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "TRS"));

  for (const [x, l] of [[31, "T"], [62, "R"], [98, "S"]]) {
    svg.append(el(doc, "text", { x, y: 81.5, fill: "#05080f", "font-size": 9.5, "font-family": "var(--font-mono)", "font-weight": 800, "text-anchor": "middle" }, l));
  }

  const tipExtra = pttTipOn ? " + PTT (/ptttip on)" : " (/ptttip off)";
  const rows = [
    { y: 50, color: "#38bdf8", text: `Tip: ${formatActionLabel("paddle-tip", tip)}`, sub: `Note 20 / Tip${tipExtra}`, active: tip !== "none" },
    { y: 82, color: "#f472b6", text: `Ring: ${formatActionLabel("paddle-ring", ring)}`, sub: "Standard stereo paddle Ring", active: ring !== "none" },
    { y: 114, color: "#94a3b8", text: "Sleeve: Common Ground", sub: "No 3rd input (MIDI+ adds Sleeve)", active: true },
  ];
  for (const r of rows) {
    svg.append(el(doc, "circle", { cx: 164, cy: r.y - 3, r: 4, fill: r.active ? r.color : "#334155" }));
    svg.append(el(doc, "text", { x: 174, y: r.y, fill: r.active ? "#f1f5f9" : "#64748b", "font-size": 10.5, "font-family": "var(--font-mono)", "font-weight": 700 }, r.text));
    svg.append(el(doc, "text", { x: 174, y: r.y + 12, fill: "#7d93b3", "font-size": 8.5, "font-family": "var(--font-sans)" }, r.sub));
  }

  return svg;
}

function drawSerialTrsDiagram(doc) {
  const svg = el(doc, "svg", { viewBox: "0 0 388 142", class: "hk-svg", role: "img", "aria-label": "HaliKey Serial 3.5mm TRS pinout" });
  svg.append(el(doc, "rect", { x: 1, y: 1, width: 386, height: 140, rx: 8, fill: "#0c1324", stroke: "#283a5e" }));
  svg.append(el(doc, "text", { x: 14, y: 22, fill: "#e2eeff", "font-size": 12, "font-family": "var(--font-sans)", "font-weight": 800 }, "3.5mm TRS Socket (HaliKey Serial / v1)"));

  svg.append(el(doc, "rect", { x: 256, y: 8, width: 120, height: 20, rx: 10, fill: "#0e2d20", stroke: "#00ad64" }));
  svg.append(el(doc, "text", { x: 316, y: 21.5, fill: "#86efac", "font-size": 9.5, "font-family": "var(--font-mono)", "font-weight": 700, "text-anchor": "middle" }, "FTDI Flow Control"));

  svg.append(el(doc, "polygon", { points: "16,78 28,68 44,68 44,88 28,88", fill: "#38bdf8" }));
  svg.append(el(doc, "rect", { x: 44, y: 68, width: 4, height: 20, fill: "#05070d" }));
  svg.append(el(doc, "rect", { x: 48, y: 68, width: 28, height: 20, fill: "#f472b6" }));
  svg.append(el(doc, "rect", { x: 76, y: 68, width: 4, height: 20, fill: "#05070d" }));
  svg.append(el(doc, "rect", { x: 80, y: 68, width: 36, height: 20, fill: "#94a3b8" }));
  svg.append(el(doc, "rect", { x: 116, y: 62, width: 28, height: 32, rx: 4, fill: "#1e293b", stroke: "#64748b" }));
  svg.append(el(doc, "text", { x: 130, y: 81, fill: "#cbd5e1", "font-size": 8.5, "font-family": "var(--font-mono)", "text-anchor": "middle" }, "TRS"));

  for (const [x, l] of [[31, "T"], [62, "R"], [98, "S"]]) {
    svg.append(el(doc, "text", { x, y: 81.5, fill: "#05080f", "font-size": 9.5, "font-family": "var(--font-mono)", "font-weight": 800, "text-anchor": "middle" }, l));
  }

  const rows = [
    { y: 50, color: "#38bdf8", text: "Tip → CTS (Left Paddle / PTT)", sub: "Wire parallel PTT switch across Tip & Sleeve" },
    { y: 82, color: "#f472b6", text: "Ring → DSR & DCD (Right Paddle)", sub: "Leave Ring disconnected on PTT switch" },
    { y: 114, color: "#94a3b8", text: "Sleeve → Common Ground", sub: "Contact closure to ground (pulled to 3.3V)" },
  ];
  for (const r of rows) {
    svg.append(el(doc, "circle", { cx: 164, cy: r.y - 3, r: 4, fill: r.color }));
    svg.append(el(doc, "text", { x: 174, y: r.y, fill: "#f1f5f9", "font-size": 10.5, "font-family": "var(--font-mono)", "font-weight": 700 }, r.text));
    svg.append(el(doc, "text", { x: 174, y: r.y + 12, fill: "#7d93b3", "font-size": 8.5, "font-family": "var(--font-sans)" }, r.sub));
  }

  return svg;
}

export function renderTrrsDiagrams(
  container,
  effectiveMappings,
  { deviceModel = "pro", pttTipOn = true, onlySocket = null }: { deviceModel?: string; pttTipOn?: boolean; onlySocket?: "paddle" | "ptt" | null } = {},
) {
  const doc = container.ownerDocument;
  container.textContent = "";
  const wrap = doc.createElement("div");
  wrap.style.display = "grid";
  wrap.style.gap = "10px";

  if (deviceModel === "pro") {
    if (!onlySocket || onlySocket === "paddle") {
      wrap.append(drawTrrsSocketDiagram(doc, "Paddles Socket (Front)", effectiveMappings, "paddle"));
    }
    if (!onlySocket || onlySocket === "ptt") {
      wrap.append(drawTrrsSocketDiagram(doc, "PTT Socket (Back)", effectiveMappings, "ptt"));
    }
  } else if (deviceModel === "midi-plus") {
    wrap.append(
      drawTrrsSocketDiagram(doc, "3.5mm TRRS Socket (HaliKey MIDI+)", effectiveMappings, "paddle"),
    );
  } else if (deviceModel === "serial") {
    wrap.append(drawSerialTrsDiagram(doc));
  } else {
    wrap.append(
      drawMidiTrsDiagram(doc, effectiveMappings, pttTipOn),
    );
  }
  container.append(wrap);
}
