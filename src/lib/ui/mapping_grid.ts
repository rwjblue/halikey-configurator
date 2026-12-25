/**
 * Renders an input/knob mapping grid (`/map`) for the Configurator workspace.
 */

export interface MappingGridContext {
  draft: any;
  deviceConfig: any;
  activeDeviceId: string;
  focusedInputId: string | null;
  onInclude: (inputId: string, action: string) => void;
  onOmit: (inputId: string) => void;
}

export function renderMappingGrid(
  container: HTMLElement,
  inputs: readonly any[],
  actionsList: readonly any[],
  effective: any,
  ctx: MappingGridContext,
): void {
  const { draft, deviceConfig, activeDeviceId, focusedInputId, onInclude, onOmit } = ctx;
  container.textContent = "";

  for (const inp of inputs) {
    const included = Object.prototype.hasOwnProperty.call(draft.mappings, inp.id);
    const val = included ? draft.mappings[inp.id] : effective.mappings[inp.id];
    const changed = Boolean(
      deviceConfig &&
      deviceConfig.device === activeDeviceId &&
      included &&
      draft.mappings[inp.id] !== deviceConfig.mappings[inp.id],
    );

    const card = document.createElement("div");
    card.className = `map-item${included ? "" : " is-omitted"}${changed ? " is-changed" : ""}${focusedInputId === inp.id ? " is-focused" : ""}`;

    const head = document.createElement("div");
    head.className = "map-item-head";

    const left = document.createElement("div");
    const lbl = document.createElement("div");
    lbl.className = "map-item-label";
    lbl.textContent = inp.label;
    const meta = document.createElement("div");
    meta.className = "map-item-contact";
    meta.textContent = inp.contact ? `${inp.id} · ${inp.contact}` : inp.id;
    left.append(lbl, meta);

    const incLabel = document.createElement("label");
    incLabel.className = "inline-check small partial-include-toggle";
    incLabel.title = "Include this mapping in the preset";
    const inc = document.createElement("input");
    inc.type = "checkbox";
    inc.checked = included;
    inc.addEventListener("change", () => {
      if (inc.checked) onInclude(inp.id, val);
      else onOmit(inp.id);
    });
    incLabel.append(inc, document.createTextNode(included ? "Included" : "Leave alone"));
    head.append(left, incLabel);

    const sel = document.createElement("select");
    sel.className = "select";
    sel.setAttribute("aria-label", `Action for ${inp.label}`);
    for (const act of actionsList) {
      const opt = document.createElement("option");
      opt.value = act.id;
      opt.textContent = act.label;
      sel.append(opt);
    }
    sel.value = val;
    sel.addEventListener("change", () => onInclude(inp.id, sel.value));

    card.append(head, sel);
    if (changed) {
      const note = document.createElement("div");
      note.className = "small muted";
      note.textContent = `Device: ${deviceConfig.mappings[inp.id]}`;
      card.append(note);
    }
    container.append(card);
  }
}
