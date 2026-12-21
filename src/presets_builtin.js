/**
 * Built-in starter presets for HaliKey Pro, HaliKey MIDI+, and HaliKey MIDI.
 */

import {
  PRESET_SCHEMA,
  createDefaultMappings,
  createDefaultSettings,
} from "./model.js";

export const BUILTIN_PRESETS = Object.freeze([
  // --- HaliKey Pro Presets ---
  {
    id: "pro-factory-defaults",
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Factory Defaults (HaliKey Pro)",
    description: "Standard out-of-the-box HaliKey Pro: Iambic B at 20 WPM, 600 Hz sidetone, independent volume knobs, and default input mappings.",
    settings: createDefaultSettings("pro"),
    mappings: createDefaultMappings("pro"),
    messages: { "1": "", "2": "", "3": "", "4": "" },
  },
  {
    id: "pro-one-cable-splitter",
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Paddles + PTT on One Cable (Headset Splitter)",
    description: "Maps Paddles Sleeve to PTT so a standard CTIA headset splitter carries paddles (Headphones) and a PTT switch (Mic) on the Paddles TRRS jack.",
    settings: { mode: "b", sidetone: true },
    mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "ptt" },
    messages: {},
  },
  {
    id: "pro-paddles-and-straight-key",
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Paddles + Dedicated Straight Key on PTT Ring",
    description: "Keep dual-lever paddles on the Paddles socket while wiring a straight key to PTT Ring (with PTT on PTT Tip) — switch keys without changing menus.",
    settings: { mode: "b", sidetone: true },
    mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "ptt-tip": "ptt", "ptt-ring": "straight-key" },
    messages: {},
  },
  {
    id: "pro-contesting-pota",
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Contesting / POTA (Footswitch CQ + Break-In)",
    description: "Footswitch on PTT Ring triggers Msg 1 CQ, tighter speed knob range (15–32 WPM), automatic PTT with key + break-in, and starter POTA/CQ memories.",
    settings: {
      mode: "b",
      wpm: 22,
      wordWpm: null,
      wpmmin: 15,
      wpmmax: 32,
      interrupt: true,
      pttkey: true,
      pttlead: 15,
      ptthang: 300,
      breakin: true,
    },
    mappings: { "ptt-tip": "ptt", "ptt-ring": "msg1" },
    messages: {
      "1": "cq pota cq pota de n6mts n6mts k",
      "2": "n6mts",
      "3": "ur 599 ca ca <bk>",
      "4": "tu 73 de n6mts <sk>",
    },
  },
  {
    id: "pro-software-keyer-compat",
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Software Keyer (HaliKey MIDI / RHR Compat)",
    description: "Sends raw MIDI Notes 20 & 21 to computer software keyers, disables hardware side-tone, and keeps stored messages enabled via Note 30.",
    settings: { mode: "sw", sidetone: false, swmsg: true, timing: true },
    mappings: {},
    messages: {},
  },
  {
    id: "pro-farnsworth-master-vol",
    schema: PRESET_SCHEMA,
    device: "pro",
    name: "Farnsworth Practice + Master Volume",
    description: "20 WPM characters at 12 WPM spacing, 12–28 WPM knob range, 650 Hz soft-ramped sidetone, and Master + Relative volume knob mode.",
    settings: {
      mode: "b",
      wpm: 20,
      wordWpm: 12,
      wpmmin: 12,
      wpmmax: 28,
      tone: 650,
      ramp: 8,
      volmode: "all",
    },
    mappings: {},
    messages: { "1": "cq cq de n6mts n6mts k" },
  },

  // --- HaliKey MIDI+ Presets ---
  {
    id: "midi-plus-factory-defaults",
    schema: PRESET_SCHEMA,
    device: "midi-plus",
    name: "Factory Defaults (HaliKey MIDI+)",
    description: "Standard HaliKey MIDI+: Tip = Left Paddle, Ring = Right Paddle, Sleeve = None, 20 WPM stored messages, LED brightness 100%.",
    settings: createDefaultSettings("midi-plus"),
    mappings: createDefaultMappings("midi-plus"),
    messages: { "1": "", "2": "", "3": "", "4": "" },
  },
  {
    id: "midi-plus-splitter-ptt",
    schema: PRESET_SCHEMA,
    device: "midi-plus",
    name: "Paddles + Dedicated PTT (CTIA Headset Splitter)",
    description: "Maps Sleeve to PTT (/map paddle-sleeve ptt) so an off-the-shelf CTIA headset splitter carries paddles (Headphones) and PTT (Mic) with zero parallel wiring.",
    settings: { timing: true },
    mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "ptt" },
    messages: {},
  },
  {
    id: "midi-plus-footswitch-cq",
    schema: PRESET_SCHEMA,
    device: "midi-plus",
    name: "Paddles + Footswitch CQ Memory (Msg 1)",
    description: "Maps Sleeve (Headset Splitter Mic socket) to send stored Message 1 at 22 WPM via MIDI Note 30, with automatic PTT and paddle interrupt.",
    settings: { wpm: 22, interrupt: true, pttkey: true, pttlead: 15, ptthang: 250, breakin: true },
    mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "msg1" },
    messages: {
      "1": "cq pota cq pota de n6mts n6mts k",
      "2": "n6mts",
    },
  },
  {
    id: "midi-plus-paddles-and-straight",
    schema: PRESET_SCHEMA,
    device: "midi-plus",
    name: "Paddles + Straight Key on Sleeve",
    description: "Use dual-lever paddles on Tip/Ring and plug a straight key into Sleeve via a CTIA headset splitter.",
    settings: { timing: true },
    mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle", "paddle-sleeve": "straight-key" },
    messages: {},
  },

  // --- HaliKey MIDI (Original 2-input) Presets ---
  {
    id: "midi-factory-defaults",
    schema: PRESET_SCHEMA,
    device: "midi",
    name: "Factory Defaults (HaliKey MIDI)",
    description: "Standard original HaliKey MIDI: Tip = Left Paddle + PTT on Tip (/ptttip on), Ring = Right Paddle, 20 WPM stored messages, LED brightness 100%.",
    settings: createDefaultSettings("midi"),
    mappings: createDefaultMappings("midi"),
    messages: { "1": "", "2": "", "3": "", "4": "" },
  },
  {
    id: "midi-cw-only-no-ptttip",
    schema: PRESET_SCHEMA,
    device: "midi",
    name: "CW Paddles Only (Disable PTT on Tip)",
    description: "Turns off /ptttip so pressing Tip sends only Left Paddle (Note 20) without simultaneously asserting PTT (Note 31).",
    settings: { ptttip: false, timing: true },
    mappings: { "paddle-tip": "left-paddle", "paddle-ring": "right-paddle" },
    messages: {},
  },
  {
    id: "midi-straight-and-msg",
    schema: PRESET_SCHEMA,
    device: "midi",
    name: "Straight Key (Tip) + CQ Message (Ring)",
    description: "Maps Tip to Straight Key (Note 30) and Ring to trigger stored Message 1 (with /ptttip off).",
    settings: { ptttip: false, wpm: 20, interrupt: true },
    mappings: { "paddle-tip": "straight-key", "paddle-ring": "msg1" },
    messages: { "1": "cq cq de n6mts n6mts k" },
  },
]);

export function getBuiltinPresetsForDevice(deviceId) {
  return BUILTIN_PRESETS.filter((p) => p.device === deviceId);
}
