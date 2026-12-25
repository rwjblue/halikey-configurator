/**
 * Hardware-First Inline Dongle Bench layout for HaliKey MIDI (2-input TRS + /ptttip)
 * and HaliKey MIDI+ (3-input TRRS + Sleeve CTIA splitter).
 *
 * Keeps the physical dongle, 3.5mm plug contacts, /swap, /ptttip (MIDI), and Status LED
 * visible in one unified workspace above the fold, groups all 8 message-only settings
 * directly inside Stored CW Messages, and tucks diagnostics into a collapsed drawer.
 */

import { MESSAGE_SLOTS } from "../../model.ts";
import { createHardwarePanel } from "../../panel_svg.ts";
import { pulseTargetElement, type ConfigViewContext } from "../config_context.ts";
import {
  createAdvancedDiagnosticsDrawer,
  createJackCardWidget,
  createLedWidget,
  createMessagesWidget,
  createPttTimingWidget,
  createSettingSwitch,
  createSpeedWidget,
} from "../widgets/controls.ts";

export interface DeviceLayoutHandle {
  deviceModel: string;
  update: (ctx: ConfigViewContext) => void;
  focusTarget: (target: string) => void;
}

export function mountMidiLayout(container: HTMLElement, deviceModel: "midi" | "midi-plus"): DeviceLayoutHandle {
  const isPlus = deviceModel === "midi-plus";
  let latestCtx: ConfigViewContext | null = null;
  let previewLedColor = "blue";

  container.textContent = "";
  const root = document.createElement("div");
  root.className = "view-section midi-bench-layout";

  // --- 1. Hardware-First Inline Dongle & 3.5mm Plug Bench ---
  const benchCard = document.createElement("section");
  benchCard.className = "card";
  benchCard.id = "sec-midi-bench";
  benchCard.setAttribute("aria-labelledby", "midi-bench-h");

  const benchHead = document.createElement("div");
  benchHead.className = "row spread";
  const benchTitleWrap = document.createElement("div");
  const benchH = document.createElement("h2");
  benchH.id = "midi-bench-h";
  benchH.textContent = isPlus
    ? "HaliKey MIDI+ — 3.5mm TRRS Jack & Status LED"
    : "HaliKey MIDI — 3.5mm TRS Jack & Status LED";
  const benchSub = document.createElement("p");
  benchSub.className = "small muted";
  benchSub.textContent = isPlus
    ? "Configure Tip, Ring 1, and Sleeve (CTIA splitter PTT/footswitch) directly beside the dongle, plus Status LED brightness."
    : "Configure Tip and Ring, optional parallel PTT on Tip (/ptttip), paddle swap, and Status LED brightness in one place.";
  benchTitleWrap.append(benchH, benchSub);

  const benchActions = document.createElement("div");
  benchActions.className = "row";
  const resetMapBtn = document.createElement("button");
  resetMapBtn.type = "button";
  resetMapBtn.className = "btn btn-ghost btn-sm";
  resetMapBtn.textContent = "Reset jack defaults";
  resetMapBtn.addEventListener("click", () => latestCtx?.resetMappingsToDefaults());
  const trySimBtn = document.createElement("button");
  trySimBtn.type = "button";
  trySimBtn.className = "btn btn-secondary btn-sm";
  trySimBtn.textContent = "Load draft into Simulator →";
  trySimBtn.addEventListener("click", () => latestCtx?.loadIntoSimulator());
  benchActions.append(resetMapBtn, trySimBtn);
  benchHead.append(benchTitleWrap, benchActions);
  benchCard.append(benchHead);

  const benchGrid = document.createElement("div");
  benchGrid.className = "midi-bench-grid";

  // Left column: Live Dongle SVG + Status LED control directly beneath it
  const leftCol = document.createElement("div");
  leftCol.className = "midi-bench-left";
  const panelMount = document.createElement("div");
  panelMount.className = "panel-mount";

  const focusTarget = (target: string) => {
    if (target === "connection") {
      latestCtx?.jumpToConnection();
    } else if (target === "leds" || target === "device") {
      pulseTargetElement(ledWidget.element);
    } else {
      pulseTargetElement(jackWidget.element);
    }
  };

  const panel = createHardwarePanel(panelMount, {
    deviceModel,
    mode: "configurator",
    onSelect: focusTarget,
  });

  const ledWidget = createLedWidget({
    showColorChips: true,
    onPreviewColor: (color) => {
      previewLedColor = color;
      if (latestCtx) updatePanel(latestCtx);
    },
  });

  leftCol.append(panelMount, ledWidget.element);

  // Right column: Interactive 3.5mm TRS / TRRS Jack Card
  const jackRecipes = isPlus
    ? [
        {
          label: "TRS Paddles (Factory)",
          mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "none" },
          settings: { swap: false },
        },
        {
          label: "Paddles + CTIA PTT",
          mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "ptt" },
          settings: { swap: false },
        },
        {
          label: "Paddles + Footswitch CQ",
          mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "msg1" },
          settings: { swap: false },
        },
        {
          label: "Paddles + Straight Key",
          mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "straight-key" },
        },
      ]
    : [
        {
          label: "Paddles + PTT on Tip",
          mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle" },
          settings: { ptttip: true, swap: false },
        },
        {
          label: "CW Paddles Only",
          mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle" },
          settings: { ptttip: false, swap: false },
        },
        {
          label: "Straight Key + CQ Msg 1",
          mappings: { "paddle-tip": "straight-key", "paddle-ring": "msg1" },
          settings: { ptttip: false },
        },
      ];

  const jackWidget = createJackCardWidget({
    socket: "paddle",
    title: isPlus ? "3.5mm TRRS Jack (Tip · Ring 1 · Sleeve)" : "3.5mm TRS Jack (Tip · Ring)",
    subtitle: isPlus
      ? "Assign each contact directly. Tip & Ring 1 go to the headphone side of a CTIA splitter; Sleeve goes to the mic side."
      : "Assign Tip and Ring directly. Enable /ptttip if you wire a parallel PTT switch across Tip & Sleeve.",
    hasSleeve: isPlus,
    hasPttTip: !isPlus,
    showSwap: true,
    deviceModel,
    quickRecipes: jackRecipes,
  });

  benchGrid.append(leftCol, jackWidget.element);
  benchCard.append(benchGrid);
  root.append(benchCard);

  // --- 2. Stored CW Messages & Playback (owns all 8 message-only settings!) ---
  const msgCard = document.createElement("section");
  msgCard.className = "card";
  msgCard.id = "sec-midi-messages";
  msgCard.setAttribute("aria-labelledby", "midi-msg-h");

  const msgHead = document.createElement("div");
  msgHead.className = "row spread";
  const msgTitleWrap = document.createElement("div");
  const msgH = document.createElement("h2");
  msgH.id = "midi-msg-h";
  msgH.innerHTML = "Stored CW Messages &amp; Playback (<code>/msg 1–4</code>)";
  const msgSub = document.createElement("p");
  msgSub.className = "small muted";
  msgSub.textContent = "Messages transmit timed CW over MIDI Note 30 via /sendmsg or a mapped input. Speed, weights, interrupt, and Auto-PTT below apply only to these stored messages.";
  msgTitleWrap.append(msgH, msgSub);

  const msgRight = document.createElement("div");
  msgRight.className = "row";
  const msgCountBadge = document.createElement("span");
  msgCountBadge.className = "badge";
  const incAllMsgBtn = document.createElement("button");
  incAllMsgBtn.type = "button";
  incAllMsgBtn.className = "btn btn-ghost btn-sm partial-bulk-btn";
  incAllMsgBtn.textContent = "Include all Messages & Playback";
  incAllMsgBtn.addEventListener("click", () => {
    latestCtx?.includeGroup(
      {
        messages: [...MESSAGE_SLOTS],
        settings: ["wpm", "wordWpm", "weights", "interrupt", "pttkey", "pttlead", "ptthang", "breakin"],
      },
      "Included all Stored CW Messages & Playback settings.",
    );
  });
  msgRight.append(msgCountBadge, incAllMsgBtn);
  msgHead.append(msgTitleWrap, msgRight);

  const messagesWidget = createMessagesWidget({ pairWithButtons: false, compact: true });
  const interruptSwitch = createSettingSwitch(
    "interrupt",
    "Paddles/key stop active message (/interrupt)",
    "Touching a paddle or straight key immediately aborts stored message playback.",
  );
  const speedWidget = createSpeedWidget({ hasSpeedKnob: false, compact: true });
  const pttTimingWidget = createPttTimingWidget({ scopeLabel: "stored CW messages", compact: true });

  const playbackGrid = document.createElement("div");
  playbackGrid.className = "midi-playback-grid";
  playbackGrid.append(speedWidget.element, pttTimingWidget.element);

  msgCard.append(msgHead, messagesWidget.element, interruptSwitch.element, playbackGrid);
  root.append(msgCard);

  // --- 3. Advanced Signal & Diagnostics (collapsed unless modified) ---
  const advDrawer = createAdvancedDiagnosticsDrawer();
  root.append(advDrawer.element);

  container.append(root);

  function updatePanel(ctx: ConfigViewContext) {
    const s = ctx.effective.settings;
    const ledOn = Boolean(s.led);
    const pct = s.ledbrightness ?? 100;
    panel.update({
      leds: {
        brightness: ledOn ? pct / 100 : 0,
        status: ledOn ? previewLedColor : "off",
      },
      annotations: {
        ledLabel: ledOn ? `${pct}%` : "OFF",
      },
    });
  }

  return {
    deviceModel,
    focusTarget,
    update(ctx) {
      latestCtx = ctx;
      updatePanel(ctx);
      ledWidget.update(ctx);
      jackWidget.update(ctx);
      messagesWidget.update(ctx);
      interruptSwitch.update(ctx);
      speedWidget.update(ctx);
      pttTimingWidget.update(ctx);
      advDrawer.update(ctx);

      const filled = MESSAGE_SLOTS.filter((slot) => (ctx.effective.messages[slot] || "").trim().length > 0).length;
      const msgChanges = ctx.countGroupChanges({
        messages: [...MESSAGE_SLOTS],
        settings: ["wpm", "wordWpm", "weights", "interrupt", "pttkey", "pttlead", "ptthang", "breakin"],
      });
      msgCountBadge.className = msgChanges > 0 ? "badge badge-warn" : "badge";
      msgCountBadge.textContent = msgChanges > 0
        ? `${filled}/4 set · ${msgChanges} modified`
        : `${filled}/4 set · Note 30`;
    },
  };
}
