/**
 * Device transport layer for HaliKey Pro:
 * - WebSerialTransport: real USB CDC serial connection (VID 0x2E8A, PID 0x10CD)
 * - VirtualTransport: connects directly to the in-browser VirtualHaliKeyPro
 */

import {
  USB_PID_PRO,
  USB_VID,
  createFactoryConfig,
  resolveEffectiveConfig,
} from "./model.js";
import { parseDumpText, parseShowText } from "./cli_protocol.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripEcho(command, response) {
  const lines = response.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines.length > 0 && lines[0].trim().toLowerCase() === command.trim().toLowerCase()) {
    lines.shift();
  }
  // Remove trailing bare prompt lines if firmware emits "> " or similar.
  while (lines.length > 0 && /^[>$]\s*$/.test(lines[lines.length - 1])) {
    lines.pop();
  }
  return lines.join("\n").trim();
}

export function isWebSerialSupported() {
  return typeof navigator !== "undefined" && Boolean(navigator.serial);
}

class BaseTransport {
  constructor(kind) {
    this.kind = kind;
    this.connected = false;
    this.label = "";
    this._logListeners = new Set();
    this._disconnectListeners = new Set();
    this._queue = Promise.resolve();
  }

  onLog(fn) {
    this._logListeners.add(fn);
    return () => this._logListeners.delete(fn);
  }

  onDisconnect(fn) {
    this._disconnectListeners.add(fn);
    return () => this._disconnectListeners.delete(fn);
  }

  _emitLog(dir, text) {
    for (const fn of this._logListeners) fn({ time: Date.now(), dir, text });
  }

  _emitDisconnect(reason = "") {
    this.connected = false;
    for (const fn of this._disconnectListeners) fn(reason);
  }

  _enqueue(task) {
    const run = this._queue.then(task, task);
    this._queue = run.catch(() => {});
    return run;
  }

  async readDeviceState() {
    const rawShow = await this.sendCommand("/show", { idleMs: 220, maxWaitMs: 2000 });
    const rawDump = await this.sendCommand("/dump", { idleMs: 240, maxWaitMs: 2500 });
    const showInfo = parseShowText(rawShow);
    const parsedDump = parseDumpText(rawDump);
    const config = resolveEffectiveConfig(parsedDump.preset, createFactoryConfig());
    return {
      config,
      showInfo,
      rawShow,
      rawDump,
      warnings: parsedDump.warnings,
      recognizedCount: parsedDump.recognizedCount,
    };
  }

  async applyCommands(commands, { save = true, onProgress = null } = {}) {
    const results = [];
    const list = [...commands];
    if (save) list.push("/save");
    for (let i = 0; i < list.length; i++) {
      const cmd = list[i];
      if (onProgress) onProgress({ index: i, total: list.length, command: cmd });
      const response = await this.sendCommand(cmd, { idleMs: 140, maxWaitMs: 1500 });
      results.push({ command: cmd, response });
    }
    const readback = await this.readDeviceState();
    return { results, readback };
  }
}

export class WebSerialTransport extends BaseTransport {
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

  async connect({ showAllPorts = false } = {}) {
    if (!isWebSerialSupported()) {
      throw new Error("WebSerial is not available in this browser. Use Chrome or Edge on desktop.");
    }
    const options = showAllPorts
      ? {}
      : { filters: [{ usbVendorId: USB_VID, usbProductId: USB_PID_PRO }] };
    const port = await navigator.serial.requestPort(options);
    await port.open({ baudRate: 115200 });
    this.port = port;
    this.connected = true;
    const info = port.getInfo ? port.getInfo() : {};
    const vid = info.usbVendorId ? `0x${info.usbVendorId.toString(16).toUpperCase()}` : "";
    const pid = info.usbProductId ? `0x${info.usbProductId.toString(16).toUpperCase()}` : "";
    this.label = vid && pid ? `HaliKey Pro USB (${vid}:${pid})` : "HaliKey Pro (USB Serial)";

    this.writer = port.writable.getWriter();
    this.reader = port.readable.getReader();
    port.addEventListener?.("disconnect", this._onPortDisconnect);
    this._readLoopPromise = this._readLoop();
    this._emitLog("sys", `Connected to ${this.label}`);
    // Brief settle window in case opening CDC emits a welcome banner
    await sleep(120);
    this._rxBuffer = "";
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
      while (performance.now() - start < maxWaitMs) {
        await sleep(25);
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
  constructor(virtualDevice) {
    super("virtual");
    this.device = virtualDevice;
  }

  async connect() {
    this.connected = true;
    this.label = `Virtual HaliKey Pro-${this.device.deviceId}`;
    this._emitLog("sys", `Connected to ${this.label} (in-browser simulator)`);
  }

  sendCommand(command) {
    return this._enqueue(async () => {
      if (!this.connected) throw new Error("Virtual HaliKey Pro is not connected.");
      const clean = String(command).trim();
      this._emitLog("tx", clean);
      await sleep(20);
      const response = this.device.execCommand(clean, performance.now());
      this.label = `Virtual HaliKey Pro-${this.device.deviceId}`;
      if (response) this._emitLog("rx", response);
      return response;
    });
  }

  async disconnect() {
    this._emitLog("sys", "Disconnected from Virtual HaliKey Pro.");
    this._emitDisconnect("Disconnected by user.");
  }
}
