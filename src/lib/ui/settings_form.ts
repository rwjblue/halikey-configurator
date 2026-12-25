/**
 * Renders category settings cards (Keyer, Audio, PTT, Device) for the Configurator.
 */

import { KEYER_MODES, VOLUME_MODES, WEIGHT_BOUNDS, valuesEqual } from "../model.ts";

export interface SettingsFormContext {
  profile: any;
  settingDefs: readonly any[];
  draft: any;
  deviceConfig: any;
  onInclude: (key: string, value: any) => void;
  onOmit: (key: string) => void;
}

export function renderCategorySettings(
  category: string,
  container: HTMLElement,
  effective: any,
  ctx: SettingsFormContext,
): void {
  const { profile, settingDefs, draft, deviceConfig, onInclude, onOmit } = ctx;
  container.textContent = "";
  const defs = settingDefs.filter((d) => d.category === category);

  for (const def of defs) {
    const included = Object.prototype.hasOwnProperty.call(draft.settings, def.key);
    const val = included ? draft.settings[def.key] : effective.settings[def.key];
    const changed = Boolean(
      deviceConfig &&
      deviceConfig.device === profile.id &&
      included &&
      !valuesEqual(draft.settings[def.key], deviceConfig.settings[def.key]),
    );

    const card = document.createElement("div");
    card.className = `setting-card${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}`;

    const head = document.createElement("div");
    head.className = "setting-card-head";

    const titleWrap = document.createElement("div");
    const title = document.createElement("div");
    title.className = "setting-title";
    title.textContent = def.label;
    const meta = document.createElement("div");
    meta.className = "setting-meta";
    meta.textContent = profile.hasOled && def.menu ? `${def.command} · ${def.menu}` : `${def.command} · Serial CLI`;
    titleWrap.append(title, meta);

    const incLabel = document.createElement("label");
    incLabel.className = "inline-check small partial-include-toggle";
    const inc = document.createElement("input");
    inc.type = "checkbox";
    inc.checked = included;
    inc.addEventListener("change", () => {
      if (inc.checked) onInclude(def.key, val);
      else onOmit(def.key);
    });
    incLabel.append(inc, document.createTextNode(included ? "Included" : "Leave alone"));
    head.append(titleWrap, incLabel);

    const ctrlRow = document.createElement("div");
    ctrlRow.className = "setting-control-row";

    if (def.type === "enum") {
      const sel = document.createElement("select");
      sel.className = "select";
      sel.setAttribute("aria-label", def.label);
      const list = def.key === "mode" ? KEYER_MODES : VOLUME_MODES;
      for (const item of list) {
        const opt = document.createElement("option");
        opt.value = item.id;
        opt.textContent = item.label;
        sel.append(opt);
      }
      sel.value = val;
      sel.addEventListener("change", () => onInclude(def.key, sel.value));
      ctrlRow.append(sel);
    } else if (def.type === "bool") {
      const toggleLabel = document.createElement("label");
      toggleLabel.className = "inline-check";
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = Boolean(val);
      chk.setAttribute("aria-label", def.label);
      chk.addEventListener("change", () => onInclude(def.key, chk.checked));
      toggleLabel.append(chk, document.createTextNode(val ? "Enabled (On)" : "Disabled (Off)"));
      ctrlRow.append(toggleLabel);
    } else if (def.type === "int") {
      const num = document.createElement("input");
      num.type = "number";
      num.className = "input mono";
      num.min = String(def.min);
      num.max = String(def.max);
      num.step = "1";
      num.value = String(val);
      num.setAttribute("aria-label", def.label);
      num.addEventListener("change", () => {
        let n = Math.round(Number(num.value));
        if (!Number.isFinite(n)) return;
        n = Math.max(def.min, Math.min(def.max, n));
        if (def.key === "wpmmin" && effective.settings.wpmmax !== undefined && n >= effective.settings.wpmmax) {
          n = effective.settings.wpmmax - 1;
        }
        if (def.key === "wpmmax" && effective.settings.wpmmin !== undefined && n <= effective.settings.wpmmin) {
          n = effective.settings.wpmmin + 1;
        }
        if (def.key === "wpm" && effective.settings.wordWpm !== null && effective.settings.wordWpm !== undefined && n <= effective.settings.wordWpm) {
          onInclude("wordWpm", null);
        }
        onInclude(def.key, n);
      });
      ctrlRow.append(num);
      if (def.unit) {
        const u = document.createElement("span");
        u.className = "small muted mono";
        u.textContent = `${def.unit} (${def.min}–${def.max})`;
        ctrlRow.append(u);
      }
    } else if (def.type === "nullableInt") {
      const num = document.createElement("input");
      num.type = "number";
      num.className = "input mono";
      num.min = String(def.min);
      num.max = String(effective.settings.wpm);
      num.placeholder = "Standard (off)";
      num.value = val === null || val === undefined ? "" : String(val);
      num.setAttribute("aria-label", def.label);
      num.addEventListener("change", () => {
        if (num.value.trim() === "") {
          onInclude(def.key, null);
          return;
        }
        let n = Math.round(Number(num.value));
        if (!Number.isFinite(n)) return;
        n = Math.max(def.min, Math.min(effective.settings.wpm, n));
        onInclude(def.key, n === effective.settings.wpm ? null : n);
      });
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-ghost btn-sm";
      clearBtn.textContent = "Off";
      clearBtn.addEventListener("click", () => onInclude(def.key, null));
      ctrlRow.append(num, clearBtn);
    } else if (def.type === "debounce") {
      const modeSel = document.createElement("select");
      modeSel.className = "select";
      modeSel.setAttribute("aria-label", `${def.label} mode`);
      modeSel.innerHTML = `<option value="auto">Auto</option><option value="manual">Manual (ms)</option>`;
      modeSel.value = val === "auto" ? "auto" : "manual";
      const num = document.createElement("input");
      num.type = "number";
      num.className = "input mono";
      num.min = "0";
      num.max = "50";
      num.setAttribute("aria-label", `${def.label} milliseconds`);
      num.value = val === "auto" ? "5" : String(val);
      num.hidden = val === "auto";
      modeSel.addEventListener("change", () => {
        if (modeSel.value === "auto") onInclude("debounce", "auto");
        else onInclude("debounce", Math.max(0, Math.min(50, Math.round(Number(num.value) || 5))));
      });
      num.addEventListener("change", () => {
        const n = Math.max(0, Math.min(50, Math.round(Number(num.value) || 0)));
        onInclude("debounce", n);
      });
      ctrlRow.append(modeSel, num);
    } else if (def.type === "weights") {
      const grid = document.createElement("div");
      grid.className = "weights-inputs";
      const fields = [
        { sub: "dah", label: "Dah (1.5–6)", min: WEIGHT_BOUNDS.dah.min, max: WEIGHT_BOUNDS.dah.max },
        { sub: "charSpace", label: "Char space (1–15)", min: WEIGHT_BOUNDS.charSpace.min, max: WEIGHT_BOUNDS.charSpace.max },
        { sub: "wordSpace", label: "Word space (2–30)", min: WEIGHT_BOUNDS.wordSpace.min, max: WEIGHT_BOUNDS.wordSpace.max },
      ];
      for (const f of fields) {
        const fl = document.createElement("label");
        fl.textContent = f.label;
        const inp = document.createElement("input");
        inp.type = "number";
        inp.className = "input mono";
        inp.step = "0.1";
        inp.min = String(f.min);
        inp.max = String(f.max);
        inp.value = String(val[f.sub]);
        inp.addEventListener("change", () => {
          const n = Number(inp.value);
          if (!Number.isFinite(n)) return;
          const next = { ...val, [f.sub]: Math.max(f.min, Math.min(f.max, n)) };
          onInclude("weights", next);
        });
        fl.append(inp);
        grid.append(fl);
      }
      ctrlRow.append(grid);
    }

    const help = document.createElement("div");
    help.className = "small muted";
    help.textContent = def.help;

    card.append(head, ctrlRow, help);
    container.append(card);
  }
}
