/**
 * Renders the programmable CW Messages (`/msg 1–4`) editor with live Morse
 * preview, WebAudio preview, prosign insertion chips, and hardware `/playmsg`
 * / `/sendmsg` triggers.
 */

import { MESSAGE_MAX_LENGTH, MESSAGE_SLOTS } from "../model.ts";
import { COMMON_PROSIGNS, encodeMorseDisplay, estimateMessageDurationMs } from "../sim/morse.ts";

export interface MessagesEditorContext {
  profile: any;
  draft: any;
  deviceConfig: any;
  isLegacy: boolean;
  connected: boolean;
  busy: boolean;
  audioEngine: any;
  onInputEdit: (slot: string, value: string) => void;
  onInclude: (slot: string, text: string) => void;
  onOmit: (slot: string) => void;
  onSendCommand: (cmd: string) => Promise<void>;
}

export function renderMessagesEditor(
  container: HTMLElement,
  effective: any,
  ctx: MessagesEditorContext,
): void {
  const {
    profile,
    draft,
    deviceConfig,
    isLegacy,
    connected,
    busy,
    audioEngine,
    onInputEdit,
    onInclude,
    onOmit,
    onSendCommand,
  } = ctx;

  container.textContent = "";

  for (const slot of MESSAGE_SLOTS) {
    const included = Object.prototype.hasOwnProperty.call(draft.messages, slot);
    const text = included ? draft.messages[slot] : (effective.messages[slot] || "");
    const changed = Boolean(
      deviceConfig &&
      deviceConfig.device === profile.id &&
      included &&
      (draft.messages[slot] || "").trim() !== (deviceConfig.messages[slot] || "").trim(),
    );

    const card = document.createElement("div");
    card.className = `msg-card${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}`;

    const head = document.createElement("div");
    head.className = "row spread";
    const durMs = estimateMessageDurationMs(text, effective.settings);
    const durSec = durMs > 0 ? `${(durMs / 1000).toFixed(1)}s @ ${effective.settings.wpm} WPM` : "Empty";
    const lenNote = text.length > 0 ? ` · ${text.length}/${MESSAGE_MAX_LENGTH} chars` : "";
    const title = document.createElement("div");
    title.innerHTML = `<strong>Message ${slot}</strong> <span class="small muted mono">(/msg ${slot} · ${durSec}${lenNote})</span>`;

    const incLabel = document.createElement("label");
    incLabel.className = "inline-check small partial-include-toggle";
    const inc = document.createElement("input");
    inc.type = "checkbox";
    inc.checked = included;
    inc.addEventListener("change", () => {
      if (inc.checked) onInclude(slot, text);
      else onOmit(slot);
    });
    incLabel.append(inc, document.createTextNode(included ? "Included" : "Leave alone"));
    head.append(title, incLabel);

    const inputRow = document.createElement("div");
    inputRow.className = "row";
    const inp = document.createElement("input");
    inp.type = "text";
    inp.className = "input mono";
    inp.style.flex = "1 1 280px";
    inp.maxLength = MESSAGE_MAX_LENGTH;
    inp.placeholder = "e.g. cq pota de n6mts n6mts k";
    inp.value = text;

    const morseBox = document.createElement("div");
    morseBox.className = "msg-morse-preview";
    morseBox.textContent = text.trim() ? encodeMorseDisplay(text) : "(empty)";

    inp.addEventListener("input", () => {
      morseBox.textContent = inp.value.trim() ? encodeMorseDisplay(inp.value) : "(empty)";
      onInputEdit(slot, inp.value);
    });

    const playLocalBtn = document.createElement("button");
    playLocalBtn.type = "button";
    playLocalBtn.className = "btn btn-secondary btn-sm";
    playLocalBtn.textContent = "Preview audio";
    playLocalBtn.disabled = !text.trim();
    playLocalBtn.addEventListener("click", () => {
      audioEngine.previewMessage(inp.value, {
        ...effective.settings,
        tone: effective.settings.tone ?? 600,
        ramp: effective.settings.ramp ?? 5,
      });
    });

    inputRow.append(inp, playLocalBtn);

    if (profile.hasAudio) {
      const devPlayBtn = document.createElement("button");
      devPlayBtn.type = "button";
      devPlayBtn.className = "btn btn-ghost btn-sm";
      devPlayBtn.textContent = "/playmsg";
      devPlayBtn.title = "Play this message in connected HaliKey Pro headphones (does not key MIDI)";
      devPlayBtn.disabled = !connected || busy || isLegacy;
      devPlayBtn.addEventListener("click", () => { onSendCommand(`/playmsg ${slot}`); });
      inputRow.append(devPlayBtn);
    }

    const devSendBtn = document.createElement("button");
    devSendBtn.type = "button";
    devSendBtn.className = "btn btn-ghost btn-sm";
    devSendBtn.textContent = "/sendmsg";
    devSendBtn.title = `Send Message ${slot} over MIDI Note 30 on connected ${profile.name}`;
    devSendBtn.disabled = !connected || busy || isLegacy;
    devSendBtn.addEventListener("click", () => { onSendCommand(`/sendmsg ${slot}`); });
    inputRow.append(devSendBtn);

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "btn btn-ghost btn-sm";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", () => onInclude(slot, ""));
    inputRow.append(clearBtn);

    const chips = document.createElement("div");
    chips.className = "prosign-chips";
    for (const ps of COMMON_PROSIGNS) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip-btn";
      chip.textContent = ps.label;
      chip.title = `Insert ${ps.token} — ${ps.meaning}`;
      chip.addEventListener("click", () => {
        const next = (inp.value ? inp.value.trimEnd() + " " : "") + ps.token;
        onInclude(slot, next);
      });
      chips.append(chip);
    }

    card.append(head, inputRow, chips, morseBox);
    container.append(card);
  }
}
