/**
 * Interactive HaliKey Pro Simulator view:
 * - Real-time animation loop driving VirtualHaliKeyPro + WebAudio mixer
 * - Interactive OLED, Msg 1–4 buttons, rotary knobs, keyboard/pointer/WebMIDI paddles
 * - Plug & Boot-Short lab + MoMIDI event monitor + direct virtual serial console
 */

import { MENU_TREE } from "./sim/virtual_device.js";
import { createHardwarePanel } from "./panel_svg.js";

const $ = (id) => document.getElementById(id);

export function initSimulator({ virtualDevice, audioEngine, onLinkConfigurator }) {
  let audioOn = false;
  let ctrlPaddles = false;
  let midiAccess = null;
  let lastRenderedMidiLen = 0;
  let lastRenderedCliLen = 0;
  const latchedInputs = new Set();

  const panel = createHardwarePanel($("sim-panel-mount"), {
    mode: "simulator",
    onButtonPress: (inputId, down) => {
      virtualDevice.setInput(inputId, down, performance.now());
    },
  });

  function appendSimCli(text) {
    const log = $("sim-cli-log");
    log.textContent += text + "\n";
    log.scrollTop = log.scrollHeight;
  }

  // Sync knob sliders <-> virtual device
  const knobUsb = $("sim-knob-usb");
  const knobMorse = $("sim-knob-morse");
  const knobSpeed = $("sim-knob-speed");

  knobUsb.addEventListener("input", () => {
    virtualDevice.setKnob("usb-knob", Number(knobUsb.value) / 100, performance.now());
  });
  knobMorse.addEventListener("input", () => {
    virtualDevice.setKnob("morse-knob", Number(knobMorse.value) / 100, performance.now());
  });
  knobSpeed.addEventListener("input", () => {
    virtualDevice.setKnob("speed-knob", Number(knobSpeed.value) / 100, performance.now());
  });

  // Audio toggle & RX audio toggle
  $("btn-sim-audio").addEventListener("click", () => {
    audioOn = !audioOn;
    audioEngine.setEnabled(audioOn);
    $("btn-sim-audio").textContent = audioOn ? "Audio On" : "Enable Audio";
    $("btn-sim-audio").classList.toggle("btn-primary", !audioOn);
    $("btn-sim-audio").classList.toggle("btn-secondary", audioOn);
  });

  $("chk-sim-rx").addEventListener("change", (e) => {
    if (e.target.checked && !audioOn) {
      audioOn = true;
      audioEngine.setEnabled(true);
      $("btn-sim-audio").textContent = "Audio On";
      $("btn-sim-audio").classList.remove("btn-primary");
      $("btn-sim-audio").classList.add("btn-secondary");
    }
    audioEngine.setRxEnabled(e.target.checked);
  });

  // OLED Menu helper buttons
  $("btn-sim-menu-toggle").addEventListener("click", () => {
    virtualDevice.toggleMenu(performance.now());
  });

  for (const btn of document.querySelectorAll(".sim-nav-btn")) {
    const id = btn.dataset.btn;
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      virtualDevice.setInput(id, true, performance.now());
    });
    const up = () => virtualDevice.setInput(id, false, performance.now());
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointerleave", up);
  }

  // Key pads (pointer hold + Shift-click latch)
  const padButtons = [...document.querySelectorAll(".key-pad")];
  for (const pad of padButtons) {
    const inputId = pad.dataset.input;
    pad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (e.shiftKey) {
        if (latchedInputs.has(inputId)) {
          latchedInputs.delete(inputId);
          virtualDevice.setInput(inputId, false, performance.now());
        } else {
          latchedInputs.add(inputId);
          virtualDevice.setInput(inputId, true, performance.now());
        }
        return;
      }
      latchedInputs.delete(inputId);
      virtualDevice.setInput(inputId, true, performance.now());
    });
    const release = () => {
      if (latchedInputs.has(inputId)) return;
      virtualDevice.setInput(inputId, false, performance.now());
    };
    pad.addEventListener("pointerup", release);
    pad.addEventListener("pointerleave", release);
  }

  // Keyboard shortcuts (only when Simulator view is visible and focus not in text field)
  $("chk-sim-ctrl-paddles").addEventListener("change", (e) => {
    ctrlPaddles = e.target.checked;
  });

  function isSimActive() {
    return !$("view-simulator").hidden;
  }

  function isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  function mapKeyEventToInput(e) {
    if (ctrlPaddles && e.code === "ControlLeft") return "paddle-tip";
    if (ctrlPaddles && e.code === "ControlRight") return "paddle-ring";
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (e.key === "[") return "paddle-tip";
    if (e.key === "]") return "paddle-ring";
    if (e.code === "Space") return "ptt-ring";
    if (e.key.toLowerCase() === "p") return "ptt-tip";
    if (e.key.toLowerCase() === "s") return "paddle-sleeve";
    if (e.key.toLowerCase() === "o") return "ohis-ptt";
    return null;
  }

  window.addEventListener("keydown", (e) => {
    if (!isSimActive() || isTypingTarget(e.target) || e.repeat) return;
    const inp = mapKeyEventToInput(e);
    if (!inp) return;
    e.preventDefault();
    virtualDevice.setInput(inp, true, performance.now());
  });

  window.addEventListener("keyup", (e) => {
    if (!isSimActive()) return;
    const inp = mapKeyEventToInput(e);
    if (!inp) return;
    e.preventDefault();
    virtualDevice.setInput(inp, false, performance.now());
  });

  // WebMIDI hardware key input (drives the simulator from a real HaliKey MIDI / Vail adapter!)
  $("btn-sim-midi").addEventListener("click", async () => {
    if (!navigator.requestMIDIAccess) {
      $("sim-midi-in-status").textContent = "WebMIDI not supported in this browser.";
      return;
    }
    try {
      midiAccess = await navigator.requestMIDIAccess();
      let count = 0;
      for (const input of midiAccess.inputs.values()) {
        count++;
        input.onmidimessage = (ev) => {
          const [status, note, velocity] = ev.data;
          const cmd = status & 0xf0;
          const pressed = cmd === 0x90 && velocity > 0;
          const released = cmd === 0x80 || (cmd === 0x90 && velocity === 0);
          if (!pressed && !released) return;
          const now = performance.now();
          // MoMIDI (20/21/30/31) and Vail (1/2/0)
          if (note === 20 || note === 1) virtualDevice.setInput("paddle-tip", pressed, now);
          else if (note === 21 || note === 2) virtualDevice.setInput("paddle-ring", pressed, now);
          else if (note === 30 || note === 0) virtualDevice.setInput("ptt-ring", pressed, now);
          else if (note === 31) virtualDevice.setInput("ptt-tip", pressed, now);
        };
      }
      $("sim-midi-in-status").textContent = count > 0
        ? `Listening on ${count} MIDI input${count === 1 ? "" : "s"} (MoMIDI 20/21/30/31 & Vail 1/2/0).`
        : "No MIDI inputs detected.";
    } catch (err) {
      $("sim-midi-in-status").textContent = `MIDI error: ${err.message}`;
    }
  });

  // Plug & Power Cycle controls
  $("sim-plug-paddles").addEventListener("change", (e) => {
    virtualDevice.setPlug("paddles", e.target.value);
  });
  $("sim-plug-ptt").addEventListener("change", (e) => {
    virtualDevice.setPlug("ptt", e.target.value);
  });
  $("btn-sim-power-cycle").addEventListener("click", () => {
    latchedInputs.clear();
    virtualDevice.boot(performance.now());
    appendSimCli("# Power cycled Virtual HaliKey Pro.");
  });

  $("btn-sim-connect-config").addEventListener("click", () => {
    onLinkConfigurator();
  });

  // MoMIDI clear & Virtual Serial Console
  $("btn-sim-midi-clear").addEventListener("click", () => {
    virtualDevice.midiLog = [];
    lastRenderedMidiLen = 0;
    $("sim-midi-log").textContent = "";
  });

  function sendSimCli() {
    const inp = $("sim-cli-input");
    const cmd = inp.value.trim();
    if (!cmd) return;
    inp.value = "";
    appendSimCli(`> ${cmd}`);
    const resp = virtualDevice.execCommand(cmd, performance.now());
    if (resp) appendSimCli(resp);
  }
  $("btn-sim-cli-send").addEventListener("click", sendSimCli);
  $("sim-cli-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); sendSimCli(); }
  });
  $("btn-sim-cli-clear").addEventListener("click", () => {
    $("sim-cli-log").textContent = "";
  });

  appendSimCli(`# Virtual HaliKey Pro-${virtualDevice.deviceId} booted (${virtualDevice.firmwareVersion}). Type /help or /show.`);

  // --- Real-Time Animation Loop ---
  function renderFrame() {
    const now = performance.now();
    virtualDevice.step(now);

    const s = virtualDevice.config.settings;
    const oled = virtualDevice.getOledState();
    const leds = virtualDevice.getLedState();
    const mix = virtualDevice.getAudioMixGains();

    // Update audio engine
    audioEngine.updateParams({
      freq: s.tone,
      rampMs: s.ramp,
      rxGain: mix.rxGain,
      sidetoneGain: mix.sidetoneGain,
    });
    audioEngine.setKeyDown(virtualDevice.sidetoneActive);

    // Update visual enclosure
    panel.update({ oled, leds, knobs: virtualDevice.knobs });

    // Update labels & readouts
    $("sim-device-id-label").textContent = `ID: ${virtualDevice.deviceId}${virtualDevice.dirty ? " · unsaved (auto-saves in 15s)" : ""}`;
    $("sim-knob-usb-val").textContent = `${Math.round(virtualDevice.knobs["usb-knob"] * 100)}%`;
    $("sim-knob-morse-val").textContent = `${Math.round(virtualDevice.knobs["morse-knob"] * 100)}%`;
    $("sim-knob-speed-val").textContent = `${s.wpm} WPM${s.wordWpm ? ` / ${s.wordWpm}` : ""}`;
    $("sim-mix-readout").textContent =
      `Mix mode: ${s.volmode === "all" ? "All (Master + Relative)" : "USB only (Independent)"} · ` +
      `Effective RX audio: ${Math.round(mix.rxGain * 100)}% · ` +
      `Effective sidetone: ${Math.round(mix.sidetoneGain * 100)}% (${s.tone} Hz, ${s.ramp} ms ramp)`;

    // Menu breadcrumb
    if (virtualDevice.menu.open) {
      const cat = MENU_TREE[virtualDevice.menu.catIndex];
      const item = cat.items[virtualDevice.menu.itemIndex];
      const crumbs = ["Menu"];
      if (virtualDevice.menu.level >= 1) crumbs.push(cat.label);
      if (virtualDevice.menu.level >= 2) crumbs.push(item.label);
      $("sim-menu-breadcrumb").textContent = crumbs.join(" > ") + " (Msg 1 ← Back, Msg 2 ↓, Msg 3 ↑, Msg 4 → Enter)";
    } else {
      $("sim-menu-breadcrumb").textContent = "Idle (click Hold 1+4 or press Msg 1 + Msg 4 together)";
    }

    // Pad states & labels
    for (const pad of padButtons) {
      const id = pad.dataset.input;
      const lbl = pad.querySelector(`[data-map-label="${id}"]`);
      const mapped = virtualDevice.config.mappings[id];
      const disabled = virtualDevice.disabledInputs.has(id);
      if (lbl) lbl.textContent = disabled ? `${mapped} (disabled at boot)` : mapped;
      pad.classList.toggle("is-disabled-input", disabled);
      pad.classList.toggle("is-active", virtualDevice._effectiveInputActive(id));
    }

    // Boot-disabled summary
    const disabledList = [...virtualDevice.disabledInputs];
    $("sim-boot-status").textContent = disabledList.length
      ? `Boot-disabled shorted contacts: ${disabledList.join(", ")}. Power-cycle after changing plugs.`
      : "All 3.5mm contacts active (no Ring/Sleeve shorts detected at boot).";

    // Sync MIDI state pills
    for (const pill of document.querySelectorAll("#sim-midi-pills .midi-pill")) {
      pill.classList.toggle("is-on", Boolean(virtualDevice.midiState[pill.dataset.role]));
    }

    // Sync MIDI log incrementally
    if (virtualDevice.midiLog.length !== lastRenderedMidiLen) {
      lastRenderedMidiLen = virtualDevice.midiLog.length;
      const lines = virtualDevice.midiLog.slice(-40).map((ev) => {
        const type = ev.on ? "Note ON " : "Note OFF";
        const delta = ev.deltaMs !== null ? `  Δ=${String(ev.deltaMs).padStart(4, " ")} ms` : "";
        return `${type}  Note ${String(ev.note).padStart(2, " ")} (${ev.role.padEnd(8, " ")})${delta}`;
      });
      const el = $("sim-midi-log");
      el.textContent = lines.join("\n");
      el.scrollTop = el.scrollHeight;
    }

    // Sync any boot console messages emitted by virtualDevice
    if (virtualDevice.consoleLog.length !== lastRenderedCliLen) {
      for (let i = lastRenderedCliLen; i < virtualDevice.consoleLog.length; i++) {
        appendSimCli(`# ${virtualDevice.consoleLog[i].text}`);
      }
      lastRenderedCliLen = virtualDevice.consoleLog.length;
    }

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
}
