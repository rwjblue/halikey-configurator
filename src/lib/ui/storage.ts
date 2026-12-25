/**
 * Browser preset storage backed by native HaliKey `/dump` text (with `# Name:` /
 * `# Device:` / `# Description:` comment headers). Also reads legacy JSON entries
 * transparently so previously saved presets stay accessible.
 */

import { countIncludedItems, createFactoryConfig, validatePreset } from "../model.ts";
import { parseDumpText, serializeDumpScript } from "../cli_protocol.ts";

export const DUMP_STORAGE_PREFIX = "halikey-dump-preset-v1:";
const LEGACY_JSON_PREFIX = "halikey-preset-v1:";
const LEGACY_PRO_JSON_PREFIX = "halikey-pro-preset-v1:";

export interface SavedPresetSummary {
  storageKey: string;
  id: string;
  name: string;
  device: string;
  itemCount: number;
}

const memoryFallback = new Map<string, string>();

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

function storageSet(key: string, val: string): void {
  try {
    localStorage.setItem(key, val);
  } catch {
    memoryFallback.set(key, val);
  }
}

function storageRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    memoryFallback.delete(key);
  }
}

function storageKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) keys.push(k);
    }
    return keys;
  } catch {
    return [...memoryFallback.keys()];
  }
}

export function makePresetStorageKey(device: string, name: string): string {
  return `${DUMP_STORAGE_PREFIX}${device}:${name}`;
}

export function savePresetToStorage(preset: any, releaseSchema: any = null): string {
  const key = makePresetStorageKey(preset.device, preset.name);
  const dumpText = serializeDumpScript(preset, {
    includeHeader: true,
    includeSave: false,
    deviceId: preset.device,
    releaseSchema,
  });
  storageSet(key, dumpText);
  // Remove any legacy JSON duplicate for the same device + name
  storageRemove(`${LEGACY_JSON_PREFIX}${preset.device}:${preset.name}`);
  return key;
}

export function loadPresetFromStorage(storageKey: string, releaseSchema: any = null) {
  const raw = storageGet(storageKey);
  if (!raw) return { ok: false, error: "Saved preset not found." };

  if (storageKey.startsWith(DUMP_STORAGE_PREFIX)) {
    const rest = storageKey.slice(DUMP_STORAGE_PREFIX.length);
    const sep = rest.indexOf(":");
    const keyDevice = sep !== -1 ? rest.slice(0, sep) : "pro";
    const keyName = sep !== -1 ? rest.slice(sep + 1) : rest;
    const parsed = parseDumpText(raw, { name: keyName, description: "", deviceId: keyDevice, releaseSchema });
    return validatePreset(parsed.preset, createFactoryConfig(parsed.preset.device || keyDevice, releaseSchema), releaseSchema);
  }

  try {
    const parsed = JSON.parse(raw);
    return validatePreset(parsed, createFactoryConfig(parsed.device || "pro", releaseSchema), releaseSchema);
  } catch {
    return { ok: false, error: "Saved preset data is corrupted." };
  }
}

export function listSavedPresetsFromStorage(): SavedPresetSummary[] {
  const items: SavedPresetSummary[] = [];
  const seen = new Set<string>();

  // Read native /dump entries first so they take priority over legacy JSON keys
  const keys = storageKeys();
  keys.sort((a, b) => {
    const aDump = a.startsWith(DUMP_STORAGE_PREFIX) ? 0 : 1;
    const bDump = b.startsWith(DUMP_STORAGE_PREFIX) ? 0 : 1;
    return aDump - bDump || a.localeCompare(b);
  });

  for (const k of keys) {
    if (k.startsWith(DUMP_STORAGE_PREFIX)) {
      const rest = k.slice(DUMP_STORAGE_PREFIX.length);
      const sep = rest.indexOf(":");
      const keyDevice = sep !== -1 ? rest.slice(0, sep) : "pro";
      const keyName = sep !== -1 ? rest.slice(sep + 1) : rest;
      const raw = storageGet(k) || "";
      const parsed = parseDumpText(raw, { name: keyName, description: "", deviceId: keyDevice });
      const device = parsed.inferredDevice || keyDevice || "pro";
      const name = parsed.preset.name || keyName;
      const dedupe = `${device}:${name}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      items.push({
        storageKey: k,
        id: k,
        name,
        device,
        itemCount: countIncludedItems(parsed.preset),
      });
    } else if (k.startsWith(LEGACY_JSON_PREFIX) || k.startsWith(LEGACY_PRO_JSON_PREFIX)) {
      try {
        const parsed = JSON.parse(storageGet(k) || "{}");
        const device = parsed.device || "pro";
        const fallbackName = k.startsWith(LEGACY_JSON_PREFIX)
          ? k.slice(LEGACY_JSON_PREFIX.length)
          : k.slice(LEGACY_PRO_JSON_PREFIX.length);
        const name = (typeof parsed.name === "string" && parsed.name.trim()) ? parsed.name.trim() : fallbackName;
        const dedupe = `${device}:${name}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        items.push({
          storageKey: k,
          id: k,
          name,
          device,
          itemCount: countIncludedItems(parsed),
        });
      } catch {
        // Ignore corrupted legacy entries
      }
    }
  }

  return items.sort((a, b) => a.name.localeCompare(b.name) || a.device.localeCompare(b.device));
}

export function deleteSavedPresetFromStorage(storageKey: string): void {
  storageRemove(storageKey);
}
