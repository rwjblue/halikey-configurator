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

  let activePreviewSlot: string | null = null;
  const previewButtons = new Map<string, HTMLButtonElement>();
  const resetPreviewButtons = () => {
    activePreviewSlot = null;
    for (const btn of previewButtons.values()) btn.textContent = "Preview audio";
  };

  container.textContent = "";

  for (const slot of MESSAGE_SLOTS) {
    const included = Object.prototype.hasOwnProperty.call(draft.messages, slot);
    const text = included ? draft.messages[slot] : (effective.messages[slot] || "");
    const isSlotModified = (val: string, incState: boolean) => Boolean(
      deviceConfig &&
      deviceConfig.device === profile.id &&
      incState &&
      val.trim() !== (deviceConfig.messages[slot] || "").trim(),
    );
    const changed = isSlotModified(text, included);

    const card = document.createElement("div");
    card.className = `msg-card${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}`;

    const head = document.createElement("div");
    head.className = "row spread";
    const title = document.createElement("div");
    const strongTitle = document.createElement("strong");
    strongTitle.textContent = `Message ${slot}`;
    const metaSpan = document.createElement("span");
    metaSpan.className = "small muted mono";
    const updateMeta = (val: string) => {
      const durMs = estimateMessageDurationMs(val, effective.settings);
      const durSec = durMs > 0 ? `${(durMs / 1000).toFixed(1)}s @ ${effective.settings.wpm} WPM` : "Empty";
      const lenNote = val.length > 0 ? ` · ${val.length}/${MESSAGE_MAX_LENGTH} chars` : "";
      metaSpan.textContent = ` (/msg ${slot} · ${durSec}${lenNote})`;
    };
    updateMeta(text);
    title.append(strongTitle, metaSpan);

    const incLabel = document.createElement("label");
    incLabel.className = "inline-check small partial-include-toggle";
    const inc = document.createElement("input");
    inc.type = "checkbox";
    inc.checked = included;
    const incText = document.createTextNode(included ? "Included" : "Leave alone");
    inc.addEventListener("change", () => {
      if (inc.checked) onInclude(slot, inp.value);
      else onOmit(slot);
    });
    incLabel.append(inc, incText);
    head.append(title, incLabel);

    const inputRow = document.createElement("div");
    inputRow.className = "row";
    const inp = document.createElement("input");
    inp.type = "text";
    inp.className = "input mono";
    inp.style.flex = "1 1 280px";
    inp.maxLength = MESSAGE_MAX_LENGTH;
    inp.placeholder = "e.g. cq pota de n6mts n6mts k";
    inp.setAttribute("aria-label", `Message ${slot} text`);
    inp.value = text;

    const morseBox = document.createElement("div");
    morseBox.className = "msg-morse-preview";
    morseBox.textContent = text.trim() ? encodeMorseDisplay(text) : "(empty)";

    const playLocalBtn = document.createElement("button");
    playLocalBtn.type = "button";
    playLocalBtn.className = "btn btn-secondary btn-sm";
    playLocalBtn.textContent = "Preview audio";
    playLocalBtn.disabled = !text.trim();
    previewButtons.set(slot, playLocalBtn);
    playLocalBtn.addEventListener("click", () => {
      if (activePreviewSlot === slot) {
        audioEngine.stopPreview?.();
        resetPreviewButtons();
        return;
      }
      resetPreviewButtons();
      activePreviewSlot = slot;
      playLocalBtn.textContent = "Stop";
      audioEngine.previewMessage(
        inp.value,
        {
          ...effective.settings,
          tone: effective.settings.tone ?? 600,
          ramp: effective.settings.ramp ?? 5,
        },
        () => {
          if (activePreviewSlot === slot) resetPreviewButtons();
        },
      );
    });

    inputRow.append(inp, playLocalBtn);

    let devPlayBtn: HTMLButtonElement | null = null;
    if (profile.hasAudio) {
      devPlayBtn = document.createElement("button");
      devPlayBtn.type = "button";
      devPlayBtn.className = "btn btn-ghost btn-sm";
      devPlayBtn.textContent = "/playmsg";
      devPlayBtn.addEventListener("click", () => { onSendCommand(`/playmsg ${slot}`); });
      inputRow.append(devPlayBtn);
    }

    const devSendBtn = document.createElement("button");
    devSendBtn.type = "button";
    devSendBtn.className = "btn btn-ghost btn-sm";
    devSendBtn.textContent = "/sendmsg";
    devSendBtn.addEventListener("click", () => { onSendCommand(`/sendmsg ${slot}`); });
    inputRow.append(devSendBtn);

    const syncHardwareButtons = (val: string, incState: boolean) => {
      const slotChanged = isSlotModified(val, incState);
      card.classList.toggle("is-changed", slotChanged);
      const disabledReason = slotChanged
        ? "Apply & Save this modified message to HaliKey before transmitting it from device memory"
        : null;
      if (devPlayBtn) {
        devPlayBtn.disabled = !connected || busy || isLegacy || slotChanged;
        devPlayBtn.title = disabledReason || "Play this message in connected HaliKey Pro headphones (does not key MIDI)";
      }
      devSendBtn.disabled = !connected || busy || isLegacy || slotChanged;
      devSendBtn.title = disabledReason || `Send Message ${slot} over MIDI Note 30 on connected ${profile.name}`;
    };
    syncHardwareButtons(text, included);

    inp.addEventListener("input", () => {
      const val = inp.value;
      morseBox.textContent = val.trim() ? encodeMorseDisplay(val) : "(empty)";
      playLocalBtn.disabled = !val.trim();
      updateMeta(val);
      inc.checked = true;
      incText.nodeValue = "Included";
      card.classList.remove("is-omitted");
      syncHardwareButtons(val, true);
      onInputEdit(slot, val);
    });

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
        if (next.length > MESSAGE_MAX_LENGTH) return;
        onInclude(slot, next);
      });
      chips.append(chip);
    }

    card.append(head, inputRow, chips, morseBox);
    container.append(card);
  }
}
