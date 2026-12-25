/**
 * Device transport layer for HaliKey Pro, HaliKey MIDI+, and HaliKey MIDI:
 * - WebSerialTransport: real USB CDC serial connection (VID 0x2E8A, PID 0x10CD & 0x10CC)
 * - VirtualTransport: connects directly to the in-browser VirtualHaliKey simulator
 */

import {
  USB_PID_MIDI,
  USB_PID_PRO,
  USB_VID,
  createFactoryConfig,
  getDeviceProfile,
  resolveEffectiveConfig,
} from "./model.ts";
import { parseDumpText, parseShowText } from "./cli_protocol.ts";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripEcho(command, response) {
  const lines = response.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines.length > 0 && lines[0].trim().toLowerCase() === command.trim().toLowerCase()) {
    lines.shift();
  }
  while (lines.length > 0 && /^[>$]\s*$/.test(lines[lines.length - 1])) {
    lines.pop();
  }
  return lines.join("\n").trim();
}

export function isWebSerialSupported() {
  return typeof navigator !== "undefined" && Boolean(navigator.serial);
}

/**
 * Return previously browser-authorized HaliKey serial ports (for 1-click Reconnect).
 */
export async function getAuthorizedHaliKeyPorts() {
  if (!isWebSerialSupported() || typeof navigator.serial.getPorts !== "function") {
    return [];
  }
  try {
    const ports = await navigator.serial.getPorts();
    return ports.filter((p) => {
      const info = p.getInfo?.() || {};
      return info.usbVendorId === USB_VID && (info.usbProductId === USB_PID_PRO || info.usbProductId === USB_PID_MIDI);
    });
  } catch {
    return [];
  }
}

const ERROR_PATTERNS = [
  /^\s*error\b/i,
  /^\s*usage\s*:/i,
  /^\s*(?:unknown command|invalid|value out of range)\b/i,
];

const NON_ERROR_PREFIX = /^\s*(?:warning|debug|msg\s+\d+\s+set|message\s+\d+)\s*:/i;

export function detectCommandError(response) {
  const text = String(response ?? "").trim();
  if (!text) return null;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (NON_ERROR_PREFIX.test(trimmed)) continue;
    if (ERROR_PATTERNS.some((re) => re.test(trimmed))) {
      return trimmed;
    }
  }
  return null;
}

export function extractCommandWarnings(response) {
  const text = String(response ?? "").trim();
  if (!text) return [];
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^warning\s*:/i.test(trimmed)) out.push(trimmed);
  }
  return out;
}

export class CommandApplyError extends Error {
  command: any;
  response: any;
  appliedCount: any;
  totalCount: any;

  constructor(message, { command, response, appliedCount, totalCount }) {
    super(message);
    this.name = "CommandApplyError";
    this.command = command;
    this.response = response;
    this.appliedCount = appliedCount;
    this.totalCount = totalCount;
  }
}

class BaseTransport {
  kind: any;
  connected: any;
  label: any;
  usbPid: any;
  _logListeners: any;
  _disconnectListeners: any;
  _queue: any;
  _expectedDisconnectReason: any;
  _didEmitDisconnect: boolean;

  constructor(kind) {
    this.kind = kind;
    this.connected = false;
    this.label = "";
    this.usbPid = null;
    this._logListeners = new Set();
    this._disconnectListeners = new Set();
    this._queue = Promise.resolve();
    this._expectedDisconnectReason = null;
    this._didEmitDisconnect = false;
  }

  onLog(fn) {
    this._logListeners.add(fn);
    return () => this._logListeners.delete(fn);
  }

  onDisconnect(fn) {
    this._disconnectListeners.add(fn);
    return () => this._disconnectListeners.delete(fn);
  }

  expectDisconnect(reason) {
    this._expectedDisconnectReason = reason;
  }

  _emitLog(dir, text) {
    for (const fn of this._logListeners) fn({ time: Date.now(), dir, text });
  }

  _emitDisconnect(reason = "") {
    if (this._didEmitDisconnect) return;
    this._didEmitDisconnect = true;
    this.connected = false;
    const effectiveReason = this._expectedDisconnectReason || reason;
    this._expectedDisconnectReason = null;
    for (const fn of this._disconnectListeners) fn(effectiveReason);
  }

  _enqueue(task) {
    const run = this._queue.then(task, task);
    this._queue = run.catch(() => {});
    return run;
  }

  async sendCommand(_cmd: string, _opts?: any): Promise<string> {
    throw new Error("sendCommand() must be implemented by transport subclass.");
  }

  updateLabelForModel(_deviceModel?: string, _deviceId?: string) {}

  async readDeviceState(releaseRegistry = null) {
    const rawShow = await this.sendCommand("/show", { idleMs: 220, maxWaitMs: 2000 });
    const preliminaryShow = parseShowText(rawShow, { usbPid: this.usbPid });

    let rawDump = "";
    let preliminaryDump = null;
    if (!preliminaryShow.legacyFirmware) {
      rawDump = await this.sendCommand("/dump", { idleMs: 240, maxWaitMs: 2500 });
      preliminaryDump = parseDumpText(rawDump, { deviceId: preliminaryShow.deviceModel || null });
    }

    const showInfo = parseShowText(rawShow, { usbPid: this.usbPid, dumpParsed: preliminaryDump });
    const hasPositiveIdentity = Boolean(
      showInfo.legacyFirmware ||
      showInfo.firmware ||
      showInfo.deviceModel ||
      preliminaryDump?.inferredDevice ||
      (preliminaryDump?.recognizedCount || 0) > 0,
    );
    if (!hasPositiveIdentity) {
      throw new Error(
        "The selected serial port did not respond like a HaliKey (/show and /dump returned no recognized data). Check that you selected the right USB port.",
      );
    }

    const deviceModel = showInfo.deviceModel || preliminaryDump?.inferredDevice || "pro";
    const firmwareVersion = showInfo.firmware || null;

    if (typeof this.updateLabelForModel === "function") {
      this.updateLabelForModel(deviceModel, showInfo.deviceId);
    }

    let releaseEntry = null;
    if (releaseRegistry) {
      releaseEntry = await releaseRegistry.resolveRelease(firmwareVersion, {
        legacy: showInfo.legacyFirmware,
      });
    }
    const releaseSchema = releaseEntry?.schema || null;

    // Re-parse /dump with the resolved deviceModel + releaseSchema so release-specific overrides are honored
    const parsedDump = !showInfo.legacyFirmware
      ? parseDumpText(rawDump, { deviceId: deviceModel, releaseSchema })
      : null;

    let config;
    if (showInfo.legacyFirmware) {
      config = createFactoryConfig("midi", releaseSchema);
      if (showInfo.legacySettings) {
        Object.assign(config.settings, showInfo.legacySettings);
      }
    } else {
      const presetWithDevice = { ...parsedDump.preset, device: deviceModel };
      config = resolveEffectiveConfig(presetWithDevice, createFactoryConfig(deviceModel, releaseSchema), releaseSchema);
    }

    return {
      deviceModel,
      firmwareVersion,
      releaseEntry,
      config,
      showInfo,
      rawShow,
      rawDump,
      warnings: parsedDump?.warnings || [],
      recognizedCount: parsedDump?.recognizedCount || 0,
    };
  }

  async applyCommands(commands, { save = true, onProgress = null, releaseRegistry = null } = {}) {
    const results = [];
    const deviceWarnings = [];
    const total = commands.length + (save ? 1 : 0);

    for (let i = 0; i < commands.length; i++) {
      const cmd = commands[i];
      if (onProgress) onProgress({ index: i, total, command: cmd });
      const response = await this.sendCommand(cmd, { idleMs: 140, maxWaitMs: 1500 });
      results.push({ command: cmd, response });
      for (const w of extractCommandWarnings(response)) {
        deviceWarnings.push(`${cmd}: ${w}`);
      }
      const errLine = detectCommandError(response);
      if (errLine) {
        this._emitLog("sys", `Stopped before /save — device rejected "${cmd}": ${errLine}`);
        throw new CommandApplyError(
          `Device rejected "${cmd}": ${errLine}. Stopped before /save (${i} of ${commands.length} commands sent).`,
          { command: cmd, response, appliedCount: i, totalCount: commands.length }
        );
      }
    }

    if (save) {
      if (onProgress) onProgress({ index: commands.length, total, command: "/save" });
      const response = await this.sendCommand("/save", { idleMs: 180, maxWaitMs: 1800 });
      results.push({ command: "/save", response });
      for (const w of extractCommandWarnings(response)) {
        deviceWarnings.push(`/save: ${w}`);
      }
      const errLine = detectCommandError(response);
      if (errLine) {
        throw new CommandApplyError(
          `Settings were sent, but /save returned an error: ${errLine}`,
          { command: "/save", response, appliedCount: commands.length, totalCount: commands.length }
        );
      }
    }

    const readback = await this.readDeviceState(releaseRegistry);
    return { results, readback, deviceWarnings };
  }
}

export class WebSerialTransport extends BaseTransport {
  port: any;
  reader: any;
  writer: any;
  decoder: any;
  encoder: any;
  usbVid: any;
  _usbTag: any;
  _rxBuffer: any;
  _lastRxAt: any;
  _readLoopPromise: any;
  _onPortDisconnect: any;

  constructor() {
    super("webserial");
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.decoder = new TextDecoder();
    this.encoder = new TextEncoder();
    this._rxBuffer = "";
    this._lastRxAt = 0;
    this._readLoopPromise = null;
    this._onPortDisconnect = () => {
      this._cleanup().finally(() => this._emitDisconnect("USB device disconnected."));
    };
  }

  async connect({ showAllPorts = false, port: existingPort = null } = {}) {
    if (!isWebSerialSupported()) {
      throw new Error("WebSerial is not available in this browser. Use Chrome or Edge on desktop.");
    }
    const options = showAllPorts
      ? {}
      : {
          filters: [
            { usbVendorId: USB_VID, usbProductId: USB_PID_PRO },
            { usbVendorId: USB_VID, usbProductId: USB_PID_MIDI },
          ],
        };
    const port = existingPort || await navigator.serial.requestPort(options);
    await port.open({ baudRate: 115200 });
    this._didEmitDisconnect = false;
    this.port = port;
    this.connected = true;
    try {
      const info = port.getInfo ? port.getInfo() : {};
      this.usbVid = info.usbVendorId || null;
      this.usbPid = info.usbProductId || null;
      this._usbTag = this.usbVid && this.usbPid
        ? `0x${this.usbVid.toString(16).toUpperCase()}:0x${this.usbPid.toString(16).toUpperCase()}`
        : "";
      this.label = this._usbTag ? `HaliKey USB (${this._usbTag})` : "HaliKey (USB Serial)";

      this.writer = port.writable.getWriter();
      this.reader = port.readable.getReader();
      port.addEventListener?.("disconnect", this._onPortDisconnect);
      this._readLoopPromise = this._readLoop();
      this._emitLog("sys", `Connected to ${this.label}`);
      await sleep(120);
      this._rxBuffer = "";
    } catch (err) {
      await this._cleanup();
      throw err;
    }
  }

  updateLabelForModel(deviceModel, deviceId = null) {
    const profile = getDeviceProfile(deviceModel);
    const idPart = deviceId ? `-${deviceId}` : "";
    this.label = this._usbTag
      ? `${profile.name}${idPart} USB (${this._usbTag})`
      : `${profile.name}${idPart} (USB Serial)`;
  }

  /**
   * Reboot the connected HaliKey into RP2040/RP2350 BOOTSEL bootloader drive mode.
   * Uses `/bootsel` on unified 2026-12-21.0+ firmware when requested, or performs
   * the standard 1200-bps touch (with DTR/RTS toggle) for older firmware.
   */
  async enterBootsel({ useCommand = false, onLog = null } = {}) {
    const port = this.port;
    if (!port) throw new Error("No USB serial port connected.");
    this.expectDisconnect("Rebooting HaliKey into BOOTSEL bootloader drive mode…");

    if (useCommand && this.connected && this.writer) {
      onLog?.("Sending /bootsel command to enter bootloader mode…");
      await this._enqueue(async () => {
        try {
          if (this.writer) {
            await this.writer.write(this.encoder.encode("/bootsel\r\n"));
            await sleep(150);
          }
        } catch {
          // Expected if board resets immediately
        }
      });
      await this._cleanup();
      this._emitDisconnect("Rebooted to BOOTSEL via /bootsel.");
      return;
    }

    // Release active reader/writer and close 115200 port first
    onLog?.("Closing 115200 baud session for 1200-bps bootloader touch…");
    await this._cleanup();
    this.port = null;

    let touchErr = null;
    try {
      onLog?.("Opening port at 1200 bps…");
      await port.open({ baudRate: 1200 });
      if (port.setSignals) {
        try {
          await port.setSignals({ dataTerminalReady: false, requestToSend: false });
          await sleep(20);
          await port.setSignals({ dataTerminalReady: true, requestToSend: false });
          await sleep(20);
          await port.setSignals({ dataTerminalReady: false, requestToSend: false });
        } catch (sigErr) {
          onLog?.(`Note: signal toggle skipped (${sigErr?.message || sigErr}); device may still reboot.`);
        }
      }
      await port.close();
      onLog?.("1200-bps touch sent. Look for the RPI-RP2 (MIDI) or RP2350 (Pro) drive.");
    } catch (err) {
      const msg = String(err?.message || err).toLowerCase();
      if (msg.includes("lost") || msg.includes("disconnected") || msg.includes("pipe") || msg.includes("transfer") || msg.includes("timed out")) {
        onLog?.("Serial port disconnected during 1200-bps touch (good sign — board is rebooting into BOOTSEL).");
      } else {
        touchErr = err;
      }
    }
    this._emitDisconnect(touchErr ? "Disconnected while attempting BOOTSEL touch." : "Sent 1200-bps touch to enter BOOTSEL mode.");
    if (touchErr) throw touchErr;
  }

  async _readLoop() {
    try {
      while (this.connected && this.reader) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          const chunk = this.decoder.decode(value, { stream: true });
          this._rxBuffer += chunk;
          this._lastRxAt = performance.now();
        }
      }
    } catch {
      // Closed or disconnected
    }
  }

  sendCommand(command, { idleMs = 180, maxWaitMs = 1800 } = {}) {
    return this._enqueue(async () => {
      if (!this.connected || !this.writer) throw new Error("Not connected to a USB serial device.");
      const clean = String(command).trim();
      this._rxBuffer = "";
      this._lastRxAt = 0;
      this._emitLog("tx", clean);
      await this.writer.write(this.encoder.encode(clean + "\r\n"));

      const start = performance.now();
      while (this.connected && performance.now() - start < maxWaitMs) {
        await sleep(25);
        if (!this.connected) break;
        if (this._lastRxAt > 0 && performance.now() - this._lastRxAt >= idleMs) {
          break;
        }
      }
      const response = stripEcho(clean, this._rxBuffer);
      this._rxBuffer = "";
      if (response) this._emitLog("rx", response);
      return response;
    });
  }

  async _cleanup() {
    this.connected = false;
    try { this.port?.removeEventListener?.("disconnect", this._onPortDisconnect); } catch {}
    try { await this.reader?.cancel(); } catch {}
    try { this.reader?.releaseLock(); } catch {}
    try { this.writer?.releaseLock(); } catch {}
    try { await this.port?.close(); } catch {}
    this.reader = null;
    this.writer = null;
    this.port = null;
  }

  async disconnect() {
    this._emitLog("sys", "Disconnected from USB serial.");
    await this._cleanup();
    this._emitDisconnect("Disconnected by user.");
  }
}

export class VirtualTransport extends BaseTransport {
  device: any;

  constructor(virtualDevice) {
    super("virtual");
    this.device = virtualDevice;
  }

  async connect() {
    this._didEmitDisconnect = false;
    this.connected = true;
    const profile = getDeviceProfile(this.device.deviceModel);
    this.usbPid = profile.usbPid;
    this.label = `Virtual ${profile.name}-${this.device.deviceId}`;
    this._emitLog("sys", `Connected to ${this.label} (in-browser simulator)`);
  }

  sendCommand(command) {
    return this._enqueue(async () => {
      if (!this.connected) throw new Error("Virtual HaliKey is not connected.");
      const clean = String(command).trim();
      this._emitLog("tx", clean);
      await sleep(20);
      const response = this.device.execCommand(clean, performance.now());
      const profile = getDeviceProfile(this.device.deviceModel);
      this.label = `Virtual ${profile.name}-${this.device.deviceId}`;
      if (response) this._emitLog("rx", response);
      return response;
    });
  }

  async disconnect() {
    this._emitLog("sys", `Disconnected from ${this.label || "Virtual HaliKey"}.`);
    this._emitDisconnect("Disconnected by user.");
  }
}
