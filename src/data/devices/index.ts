import proDevice from "./pro.json" with { type: "json" };
import midiPlusDevice from "./midi-plus.json" with { type: "json" };
import midiDevice from "./midi.json" with { type: "json" };
import serialDevice from "./serial.json" with { type: "json" };

export type DeviceId = "pro" | "midi-plus" | "midi" | "serial";
export type ConfigurableDeviceId = "pro" | "midi-plus" | "midi";

export interface DeviceVisualRefs {
  readonly oblique: string;
  readonly panelKind: DeviceId;
}

export interface DeviceCatalogEntry {
  readonly id: DeviceId;
  readonly name: string;
  readonly shortName: string;
  readonly hardwareVersion: string;
  readonly tagline: string;
  readonly cardDescription: string;
  readonly cardCta: string;
  readonly simCardDescription: string;
  readonly simCardCta: string;
  readonly introLead: string;
  readonly simDesc: string;
  readonly productUrl: string;
  readonly productLabel: string;
  readonly userGuideUrl: string;
  readonly userGuideLabel: string;
  readonly usbPid: number | null;
  readonly hasFirmware: boolean;
  readonly hasAudio: boolean;
  readonly hasOled: boolean;
  readonly hasKnobs: boolean;
  readonly hasPttSocket: boolean;
  readonly hasTrrsSleeve: boolean;
  readonly hasPttTip: boolean;
  readonly hasKeyer: boolean;
  readonly hasMessages: boolean;
  readonly visuals: DeviceVisualRefs;
  readonly digitalInputs: readonly string[];
  readonly knobInputs: readonly string[];
  readonly settings: readonly string[];
  readonly defaultOverrides: Readonly<Record<string, unknown>>;
}

export const DEVICE_CATALOG: Readonly<Record<DeviceId, DeviceCatalogEntry>> = Object.freeze({
  pro: proDevice as DeviceCatalogEntry,
  "midi-plus": midiPlusDevice as DeviceCatalogEntry,
  midi: midiDevice as DeviceCatalogEntry,
  serial: serialDevice as DeviceCatalogEntry,
});

export const DEVICE_LIST: readonly DeviceCatalogEntry[] = Object.freeze([
  DEVICE_CATALOG.pro,
  DEVICE_CATALOG.midi,
  DEVICE_CATALOG["midi-plus"],
  DEVICE_CATALOG.serial,
]);

/** Primary product families shown on the Launchpad and Simulator entry pickers. */
export const PRIMARY_DEVICE_LIST: readonly DeviceCatalogEntry[] = Object.freeze([
  DEVICE_CATALOG.pro,
  DEVICE_CATALOG.midi,
  DEVICE_CATALOG.serial,
]);

export function getDeviceCatalogEntry(deviceId?: string | null): DeviceCatalogEntry {
  if (deviceId && deviceId in DEVICE_CATALOG) {
    return DEVICE_CATALOG[deviceId as DeviceId];
  }
  return DEVICE_CATALOG.pro;
}
