/**
 * Built-in starter presets for the HaliKey Pro configurator.
 * Inspired by the FT-891 Open Firmware button presets workflow.
 */

import { PRESET_SCHEMA, createDefaultMappings, createDefaultSettings } from "./model.js";

export const BUILTIN_PRESETS = Object.freeze([
  {
    id: "factory-defaults",
    schema: PRESET_SCHEMA,
    name: "Factory Defaults",
    description: "Standard out-of-the-box HaliKey Pro configuration: Iambic B at 20 WPM, 600 Hz sidetone, independent volume knobs, and default input mappings.",
    settings: createDefaultSettings(),
    mappings: createDefaultMappings(),
    messages: { "1": "", "2": "", "3": "", "4": "" },
  },
  {
    id: "one-cable-splitter",
    schema: PRESET_SCHEMA,
    name: "Paddles + PTT on One Cable (Headset Splitter)",
    description: "Maps Paddles Sleeve to PTT so a standard CTIA headset splitter carries paddles (Headphones) and a PTT switch (Mic) on the Paddles TRRS jack.",
    settings: {
      mode: "b",
      sidetone: true,
    },
    mappings: {
      "paddle-tip": "left-paddle",
      "paddle-ring": "right-paddle",
      "paddle-sleeve": "ptt",
    },
    messages: {},
  },
  {
    id: "paddles-and-straight-key",
    schema: PRESET_SCHEMA,
    name: "Paddles + Dedicated Straight Key on PTT Ring",
    description: "Keep dual-lever paddles on the Paddles socket while wiring a straight key to PTT Ring (with PTT on PTT Tip) — switch keys without changing menus.",
    settings: {
      mode: "b",
      sidetone: true,
    },
    mappings: {
      "paddle-tip": "left-paddle",
      "paddle-ring": "right-paddle",
      "ptt-tip": "ptt",
      "ptt-ring": "straight-key",
    },
    messages: {},
  },
  {
    id: "contesting-pota",
    schema: PRESET_SCHEMA,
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
    mappings: {
      "ptt-tip": "ptt",
      "ptt-ring": "msg1",
    },
    messages: {
      "1": "cq pota cq pota de n1rwj n1rwj k",
      "2": "n1rwj",
      "3": "ur 599 ri ri <bk>",
      "4": "tu 73 de n1rwj <sk>",
    },
  },
  {
    id: "software-keyer-compat",
    schema: PRESET_SCHEMA,
    name: "Software Keyer (HaliKey MIDI / RHR Compat)",
    description: "Sends raw MIDI Notes 20 & 21 to computer software keyers, disables hardware side-tone, and keeps stored messages enabled via Note 30.",
    settings: {
      mode: "sw",
      sidetone: false,
      swmsg: true,
      timing: true,
    },
    mappings: {},
    messages: {},
  },
  {
    id: "farnsworth-master-vol",
    schema: PRESET_SCHEMA,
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
    messages: {
      "1": "cq cq de n1rwj n1rwj k",
    },
  },
]);
