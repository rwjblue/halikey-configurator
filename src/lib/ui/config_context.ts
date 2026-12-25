/**
 * Shared typed reactive context & helpers passed into device-specific
 * Configurator layouts (`midi_layout.ts`, `pro_layout.ts`) and compound widgets.
 */

import {
  createFactoryConfig,
  formatActionLabel,
  formatSettingValue,
  valuesEqual,
} from "../model.ts";

export interface ConfigViewContext {
  profile: any;
  releaseSchema: any;
  settingDefs: readonly any[];
  settingDefMap: Record<string, any>;
  mappingInputs: { all: readonly any[]; digital: readonly any[]; knobs: readonly any[] };
  draft: any;
  effective: any;
  deviceConfig: any;
  deviceShowInfo: any;
  partialMode: boolean;
  connected: boolean;
  busy: boolean;
  isLegacy: boolean;
  audioEngine: any;

  // Query helpers
  hasSetting: (key: string) => boolean;
  isSettingIncluded: (key: string) => boolean;
  isSettingChanged: (key: string) => boolean;
  isMappingIncluded: (inputId: string) => boolean;
  isMappingChanged: (inputId: string) => boolean;
  isMessageIncluded: (slot: string) => boolean;
  isMessageChanged: (slot: string) => boolean;
  deviceSettingLabel: (key: string) => string;
  deviceMappingLabel: (inputId: string) => string;
  countGroupChanges: (spec: { settings?: string[]; mappings?: string[]; messages?: string[] }) => number;
  countGroupIncluded: (spec: { settings?: string[]; mappings?: string[]; messages?: string[] }) => { included: number; total: number };
  countGroupNonDefault: (spec: { settings?: string[]; mappings?: string[] }) => number;

  // Mutation callbacks (patch in-place without tearing down DOM)
  setSetting: (key: string, value: any) => void;
  setSettingsBatch: (patch: Record<string, any>, note?: string) => void;
  omitSetting: (key: string) => void;
  setMapping: (inputId: string, action: string) => void;
  setMappingsBatch: (patch: Record<string, string>, note?: string) => void;
  omitMapping: (inputId: string) => void;
  setMessage: (slot: string, text: string, opts?: { live?: boolean }) => void;
  omitMessage: (slot: string) => void;
  includeGroup: (spec: { settings?: string[]; mappings?: string[]; messages?: string[] }, label?: string) => void;
  resetMappingsToDefaults: () => void;
  sendCommand: (cmd: string) => Promise<void>;
  loadIntoSimulator: () => void;
  jumpToConnection: () => void;
}

export function createConfigViewContext(raw: {
  profile: any;
  releaseSchema: any;
  settingDefs: readonly any[];
  mappingInputs: { all: readonly any[]; digital: readonly any[]; knobs: readonly any[] };
  draft: any;
  effective: any;
  deviceConfig: any;
  deviceShowInfo: any;
  partialMode: boolean;
  connected: boolean;
  busy: boolean;
  isLegacy: boolean;
  audioEngine: any;
  setSetting: (key: string, value: any) => void;
  setSettingsBatch: (patch: Record<string, any>, note?: string) => void;
  omitSetting: (key: string) => void;
  setMapping: (inputId: string, action: string) => void;
  setMappingsBatch: (patch: Record<string, string>, note?: string) => void;
  omitMapping: (inputId: string) => void;
  setMessage: (slot: string, text: string, opts?: { live?: boolean }) => void;
  omitMessage: (slot: string) => void;
  includeGroup: (spec: { settings?: string[]; mappings?: string[]; messages?: string[] }, label?: string) => void;
  resetMappingsToDefaults: () => void;
  sendCommand: (cmd: string) => Promise<void>;
  loadIntoSimulator: () => void;
  jumpToConnection: () => void;
}): ConfigViewContext {
  const settingDefMap: Record<string, any> = {};
  for (const d of raw.settingDefs) settingDefMap[d.key] = d;
  const factory = createFactoryConfig(raw.profile.id, raw.releaseSchema);
  const sameDeviceConnected = Boolean(raw.deviceConfig && raw.deviceConfig.device === raw.profile.id);

  const hasSetting = (key: string) => Object.prototype.hasOwnProperty.call(settingDefMap, key);
  const isSettingIncluded = (key: string) => Object.prototype.hasOwnProperty.call(raw.draft.settings, key);
  const isSettingChanged = (key: string) =>
    Boolean(
      sameDeviceConnected &&
      isSettingIncluded(key) &&
      !valuesEqual(raw.draft.settings[key], raw.deviceConfig.settings[key]),
    );

  const isMappingIncluded = (inputId: string) => Object.prototype.hasOwnProperty.call(raw.draft.mappings, inputId);
  const isMappingChanged = (inputId: string) =>
    Boolean(
      sameDeviceConnected &&
      isMappingIncluded(inputId) &&
      raw.draft.mappings[inputId] !== raw.deviceConfig.mappings[inputId],
    );

  const isMessageIncluded = (slot: string) => Object.prototype.hasOwnProperty.call(raw.draft.messages, slot);
  const isMessageChanged = (slot: string) =>
    Boolean(
      sameDeviceConnected &&
      isMessageIncluded(slot) &&
      (raw.draft.messages[slot] ?? "").trim() !== (raw.deviceConfig.messages[slot] ?? "").trim(),
    );

  const deviceSettingLabel = (key: string) =>
    sameDeviceConnected ? formatSettingValue(key, raw.deviceConfig.settings[key]) : "";

  const deviceMappingLabel = (inputId: string) =>
    sameDeviceConnected ? formatActionLabel(inputId, raw.deviceConfig.mappings[inputId]) : "";

  const countGroupChanges = ({ settings = [], mappings = [], messages = [] }: { settings?: string[]; mappings?: string[]; messages?: string[] }) => {
    let n = 0;
    for (const k of settings) if (hasSetting(k) && isSettingChanged(k)) n++;
    for (const m of mappings) if (isMappingChanged(m)) n++;
    for (const s of messages) if (isMessageChanged(s)) n++;
    return n;
  };

  const countGroupIncluded = ({ settings = [], mappings = [], messages = [] }: { settings?: string[]; mappings?: string[]; messages?: string[] }) => {
    let included = 0;
    let total = 0;
    for (const k of settings) {
      if (!hasSetting(k)) continue;
      total++;
      if (isSettingIncluded(k)) included++;
    }
    for (const m of mappings) {
      total++;
      if (isMappingIncluded(m)) included++;
    }
    for (const s of messages) {
      total++;
      if (isMessageIncluded(s)) included++;
    }
    return { included, total };
  };

  const countGroupNonDefault = ({ settings = [], mappings = [] }: { settings?: string[]; mappings?: string[] }) => {
    let n = 0;
    for (const k of settings) {
      if (!hasSetting(k)) continue;
      if (!valuesEqual(raw.effective.settings[k], factory.settings[k])) n++;
    }
    for (const m of mappings) {
      if (raw.effective.mappings[m] !== factory.mappings[m]) n++;
    }
    return n;
  };

  return {
    ...raw,
    settingDefMap,
    hasSetting,
    isSettingIncluded,
    isSettingChanged,
    isMappingIncluded,
    isMappingChanged,
    isMessageIncluded,
    isMessageChanged,
    deviceSettingLabel,
    deviceMappingLabel,
    countGroupChanges,
    countGroupIncluded,
    countGroupNonDefault,
  };
}

/**
 * Helper for pulsing a focused element smoothly without triggering full re-render.
 */
export function pulseTargetElement(el: HTMLElement | null): void {
  if (!el) return;
  const detailsParent = el.closest("details");
  if (detailsParent && !detailsParent.open) detailsParent.open = true;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("is-focused");
  // Force reflow to restart animation if clicked twice
  void el.offsetWidth;
  el.classList.add("is-focused");
  setTimeout(() => el.classList.remove("is-focused"), 1800);
}
