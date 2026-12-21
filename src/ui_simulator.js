/**
 * Interactive HaliKey Simulator view (Pro · MIDI+ · MIDI):
 * - Real-time animation loop driving VirtualHaliKey + WebAudio mixer / simulated software sidetone
 * - Adaptive hardware faceplate: HaliKey Pro 3-view enclosure vs. HaliKey MIDI+ / MIDI dongle
 * - Interactive OLED, Msg 1–4 buttons, rotary knobs (Pro) or /sendmsg triggers (MIDI/MIDI+)
 * - Keyboard / pointer / WebMIDI paddle bench, Plug & Boot-Short lab, MoMIDI monitor, Serial CLI
 */

import { getDeviceProfile } from "./model.js";
import { MENU_TREE } from "./sim/virtual_device.js";
import { createHardwarePanel } from "./panel_svg.js";

const $ = (id) => document.getElementById(id);

export function initSimulator({ virtualDevice, audioEngine, onLinkConfigurator }) {
  let audioOn = false;
  let ctrlPaddles = false;
  let midiAccess = null;
  let lastRenderedMidiLen = 0;
  let lastRenderedCliLen = 0;
  let mountedDeviceModel = null;
  let panel = null;
  const latchedInputs = new Set();

  const padButtons = [...document.querySelectorAll(".key-pad")];

  function updateAudioButtonLabel() {
    const profile = getDeviceProfile(virtualDevice.deviceModel);
    const btn = $("btn-sim-audio");
    if (profile.hasAudio) {
      btn.textContent = audioOn ? "Audio On" : "Enable Audio";
      btn.title = "Hear simulated HaliKey Pro hardware sidetone and RX audio mix";
    } else {
      btn.textContent = audioOn ? "Sim CW Tone On" : "Enable Sim CW Tone";
      btn.title = "Real HaliKey MIDI has no speaker — this simulates computer software sidetone when MIDI Notes 20/21/30 fire";
    }
    btn.classList.toggle("btn-primary", !audioOn);
    btn.classList.toggle("btn-secondary", audioOn);
  }

  function syncDeviceLayout() {
    const devId = virtualDevice.deviceModel;
    const profile = getDeviceProfile(devId);
    if (mountedDeviceModel !== devId || !panel) {
      mountedDeviceModel = devId;
      panel = createHardwarePanel($("sim-panel-mount"), {
        deviceModel: devId,
        mode: "simulator",
        onButtonPress: (inputId, down) => {
          virtualDevice.setInput(inputId, down, performance.now());
        },
      });
    }

    $("sim-page-heading").textContent = `Interactive ${profile.name} Simulator`;
    $("sim-page-desc").textContent = profile.id === "pro"
      ? "Behavioral simulation of HaliKey Pro v3.0: live iambic keying, ~2ms hardware sidetone, USB/Morse volume mixing, OLED menu, plug short detection, and MoMIDI output."
      : profile.id === "midi-plus"
        ? "Behavioral simulation of HaliKey MIDI+: 3-input TRRS jack, boot-time TRS Sleeve short detection, stored CW messages over Note 30, single RGB Status LED, and MoMIDI output."
        : "Behavioral simulation of HaliKey MIDI: 2-input TRS jack with /ptttip (parallel PTT on Tip), stored CW messages over Note 30, single RGB Status LED, and MoMIDI output.";

    $("sim-hw-title").textContent = `Virtual ${profile.name}`;
    $("sim-rx-audio-wrap").hidden = !profile.hasAudio;
    $("sim-pro-knobs-wrap").hidden = !profile.hasKnobs;
    $("sim-pro-menu-wrap").hidden = !profile.hasOled;
    $("sim-midi-msg-wrap").hidden = profile.hasOled;
    $("sim-plug-lab-wrap").hidden = !profile.hasTrrsSleeve;
    $("sim-plug-ptt-wrap").hidden = !profile.hasPttSocket;

    for (const pad of padButtons) {
      pad.hidden = !profile.digitalInputs.includes(pad.dataset.input);
    }

    if (!profile.hasAudio) {
      $("chk-sim-rx").checked = false;
      audioEngine.setRxEnabled(false);
    }
    updateAudioButtonLabel();
  }

  function appendSimCli(text) {
    const log = $("sim-cli-log");
    log.textContent += text + "\n";
    log.scrollTop = log.scrollHeight;
  }

  // Sync knob sliders <-> virtual device (Pro)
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
    updateAudioButtonLabel();
  });

  $("chk-sim-rx").addEventListener("change", (e) => {
    if (e.target.checked && !audioOn) {
      audioOn = true;
      audioEngine.setEnabled(true);
      updateAudioButtonLabel();
    }
    audioEngine.setRxEnabled(e.target.checked);
  });

  // OLED Menu helper buttons (Pro)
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

  // MIDI / MIDI+ quick /sendmsg 1–4 buttons
  for (const btn of document.querySelectorAll(".sim-sendmsg-btn")) {
    const slot = btn.dataset.slot;
    btn.addEventListener("click", () => {
      const cmd = `/sendmsg ${slot}`;
      appendSimCli(`> ${cmd}`);
      const resp = virtualDevice.execCommand(cmd, performance.now());
      if (resp) appendSimCli(resp);
    });
  }

  // Key pads (pointer hold + Shift-click latch)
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
    let candidate = null;
    if (ctrlPaddles && e.code === "ControlLeft") candidate = "paddle-tip";
    else if (ctrlPaddles && e.code === "ControlRight") candidate = "paddle-ring";
    else if (e.ctrlKey || e.metaKey || e.altKey) return null;
    else if (e.key === "[") candidate = "paddle-tip";
    else if (e.key === "]") candidate = "paddle-ring";
    else if (e.code === "Space") candidate = "ptt-ring";
    else if (e.key.toLowerCase() === "p") candidate = "ptt-tip";
    else if (e.key.toLowerCase() === "s") candidate = "paddle-sleeve";
    else if (e.key.toLowerCase() === "o") candidate = "ohis-ptt";

    if (!candidate) return null;
    const profile = getDeviceProfile(virtualDevice.deviceModel);
    return profile.digitalInputs.includes(candidate) ? candidate : null;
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
          const profile = getDeviceProfile(virtualDevice.deviceModel);
          if (note === 20 || note === 1) virtualDevice.setInput("paddle-tip", pressed, now);
          else if (note === 21 || note === 2) virtualDevice.setInput("paddle-ring", pressed, now);
          else if (note === 30 || note === 0) {
            if (profile.digitalInputs.includes("ptt-ring")) virtualDevice.setInput("ptt-ring", pressed, now);
            else virtualDevice.setInput("paddle-tip", pressed, now);
          } else if (note === 31 && profile.digitalInputs.includes("ptt-tip")) {
            virtualDevice.setInput("ptt-tip", pressed, now);
          }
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
    appendSimCli(`# Power cycled Virtual ${getDeviceProfile(virtualDevice.deviceModel).name}.`);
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

  syncDeviceLayout();
  appendSimCli(`# Virtual ${getDeviceProfile(virtualDevice.deviceModel).name}-${virtualDevice.deviceId} booted (${virtualDevice.firmwareVersion}). Type /help or /show.`);

  // --- Real-Time Animation Loop ---
  function renderFrame() {
    const now = performance.now();
    if (virtualDevice.deviceModel !== mountedDeviceModel) {
      syncDeviceLayout();
    }
    virtualDevice.step(now);

    const profile = getDeviceProfile(virtualDevice.deviceModel);
    const s = virtualDevice.config.settings;
    const oled = virtualDevice.getOledState();
    const leds = virtualDevice.getLedState();
    const mix = virtualDevice.getAudioMixGains();

    // Update audio engine (hardware sidetone on Pro; simulated software CW tone on MIDI/MIDI+)
    if (profile.hasAudio) {
      audioEngine.updateParams({
        freq: s.tone,
        rampMs: s.ramp,
        rxGain: mix.rxGain,
        sidetoneGain: mix.sidetoneGain,
      });
      audioEngine.setKeyDown(virtualDevice.sidetoneActive);
    } else {
      audioEngine.updateParams({
        freq: 650,
        rampMs: 5,
        rxGain: 0,
        sidetoneGain: 0.45,
      });
      audioEngine.setKeyDown(Boolean(
        virtualDevice.midiState.straight ||
        virtualDevice.midiState.dit ||
        virtualDevice.midiState.dah
      ));
    }

    // Update visual enclosure
    panel.update({ oled, leds, knobs: virtualDevice.knobs });

    // Update labels & readouts
    $("sim-device-id-label").textContent = `ID: ${virtualDevice.deviceId} · fw ${virtualDevice.firmwareVersion}${virtualDevice.dirty ? " · unsaved (auto-saves in 15s)" : ""}`;

    if (profile.hasKnobs) {
      $("sim-knob-usb-val").textContent = `${Math.round(virtualDevice.knobs["usb-knob"] * 100)}%`;
      $("sim-knob-morse-val").textContent = `${Math.round(virtualDevice.knobs["morse-knob"] * 100)}%`;
      $("sim-knob-speed-val").textContent = `${s.wpm} WPM${s.wordWpm ? ` / ${s.wordWpm}` : ""}`;
      $("sim-mix-readout").textContent =
        `Mix mode: ${s.volmode === "all" ? "All (Master + Relative)" : "USB only (Independent)"} · ` +
        `Effective RX audio: ${Math.round(mix.rxGain * 100)}% · ` +
        `Effective sidetone: ${Math.round(mix.sidetoneGain * 100)}% (${s.tone} Hz, ${s.ramp} ms ramp)`;
    }

    if (profile.hasOled) {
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
    }

    // Pad states & labels
    for (const pad of padButtons) {
      const id = pad.dataset.input;
      if (!profile.digitalInputs.includes(id)) continue;
      const lbl = pad.querySelector(`[data-map-label="${id}"]`);
      const mapped = virtualDevice.config.mappings[id] || "none";
      const disabled = virtualDevice.disabledInputs.has(id);
      const pttTipExtra = (profile.id === "midi" && id === "paddle-tip" && s.ptttip) ? " + PTT" : "";
      if (lbl) lbl.textContent = disabled ? `${mapped} (disabled at boot)` : `${mapped}${pttTipExtra}`;
      pad.classList.toggle("is-disabled-input", disabled);
      pad.classList.toggle("is-active", virtualDevice._effectiveInputActive(id));
    }

    // Boot-disabled summary
    if (profile.hasTrrsSleeve) {
      const disabledList = [...virtualDevice.disabledInputs];
      $("sim-boot-status").textContent = disabledList.length
        ? `Boot-disabled shorted contacts: ${disabledList.join(", ")}. Power-cycle after changing plugs.`
        : "All 3.5mm contacts active (no Ring/Sleeve shorts detected at boot).";
    }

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

    // Sync any boot/model-switch console messages emitted by virtualDevice
    if (virtualDevice.consoleLog.length !== lastRenderedCliLen) {
      for (let i = lastRenderedCliLen; i < virtualDevice.consoleLog.length; i++) {
        appendSimCli(`# ${virtualDevice.consoleLog[i].text}`);
      }
      lastRenderedCliLen = virtualDevice.consoleLog.length;
    }

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);

  return {
    refreshDevice: syncDeviceLayout,
  };
}
