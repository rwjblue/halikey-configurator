/**
 * Browser WebAudio sidetone synthesizer + simulated HF RX audio mixer.
 * Honors /tone (Hz), /ramp (ms), and /volmode (usb vs all) knob gains.
 */

import { buildMessageTimeline } from "./morse.ts";

export class HaliKeyAudioEngine {
  ctx: any;
  master: any;
  sidetoneOsc: any;
  sidetoneEnv: any;
  sidetoneVol: any;
  rxGain: any;
  rxEnabled: any;
  rxNode: any;
  rxBeaconTimer: any;
  enabled: any;
  keyDown: any;
  freq: any;
  rampMs: any;
  gains: any;
  _previewAbort: any;

  constructor() {
    this.ctx = null;
    this.master = null;
    this.sidetoneOsc = null;
    this.sidetoneEnv = null;
    this.sidetoneVol = null;
    this.rxGain = null;
    this.rxEnabled = false;
    this.rxNode = null;
    this.rxBeaconTimer = null;
    this.enabled = false;
    this.keyDown = false;
    this.freq = 600;
    this.rampMs = 5;
    this.gains = { rxGain: 0.72, sidetoneGain: 0.55 };
    this._previewAbort = null;
  }

  _ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.4;
    this.master.connect(ctx.destination);

    // Sidetone chain: osc -> env (keying ramp) -> sidetoneVol -> master
    this.sidetoneOsc = ctx.createOscillator();
    this.sidetoneOsc.type = "sine";
    this.sidetoneOsc.frequency.value = this.freq;

    this.sidetoneEnv = ctx.createGain();
    this.sidetoneEnv.gain.value = 0;

    this.sidetoneVol = ctx.createGain();
    this.sidetoneVol.gain.value = this.gains.sidetoneGain;

    this.sidetoneOsc.connect(this.sidetoneEnv);
    this.sidetoneEnv.connect(this.sidetoneVol);
    this.sidetoneVol.connect(this.master);
    this.sidetoneOsc.start();

    // Simulated RX audio chain: bandpass-filtered pink/white noise -> rxGain -> master
    const bufLen = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.015) * 0.45;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 720;
    filter.Q.value = 1.6;

    this.rxGain = ctx.createGain();
    this.rxGain.gain.value = 0;

    noise.connect(filter);
    filter.connect(this.rxGain);
    this.rxGain.connect(this.master);
    noise.start();
    this.rxNode = noise;

    return ctx;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.enabled) {
      this._ensureContext();
      this._applyGains();
    } else if (this.ctx) {
      this.setKeyDown(false);
      this.setRxEnabled(false);
    }
  }

  setRxEnabled(on) {
    this.rxEnabled = Boolean(on);
    if (this.rxEnabled && this.enabled) {
      this._ensureContext();
    }
    this._applyGains();
  }

  updateParams({ freq, rampMs, rxGain, sidetoneGain }) {
    if (typeof freq === "number") {
      this.freq = Math.max(10, Math.min(4000, freq));
      if (this.sidetoneOsc && this.ctx) {
        this.sidetoneOsc.frequency.setTargetAtTime(this.freq, this.ctx.currentTime, 0.01);
      }
    }
    if (typeof rampMs === "number") {
      this.rampMs = Math.max(1, Math.min(20, rampMs));
    }
    if (typeof rxGain === "number") this.gains.rxGain = rxGain;
    if (typeof sidetoneGain === "number") this.gains.sidetoneGain = sidetoneGain;
    this._applyGains();
  }

  _applyGains() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.sidetoneVol) {
      this.sidetoneVol.gain.setTargetAtTime(this.enabled ? this.gains.sidetoneGain : 0, now, 0.012);
    }
    if (this.rxGain) {
      const target = this.enabled && this.rxEnabled ? this.gains.rxGain * 0.42 : 0;
      this.rxGain.gain.setTargetAtTime(target, now, 0.02);
    }
  }

  setKeyDown(down) {
    const next = Boolean(down) && this.enabled;
    if (next === this.keyDown) return;
    this.keyDown = next;
    if (!this.ctx || !this.sidetoneEnv) return;
    const now = this.ctx.currentTime;
    const rampSec = this.rampMs / 1000;
    const g = this.sidetoneEnv.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(next ? 1.0 : 0.0, now + rampSec);
  }

  /**
   * Short one-shot beep for previewing /tone & /ramp inside the configurator.
   */
  beep(freq = 600, rampMs = 5, durationMs = 220) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const now = ctx.currentTime;
    const ramp = Math.max(0.001, Math.min(0.02, rampMs / 1000));
    const dur = durationMs / 1000;
    const effRamp = Math.min(ramp, dur / 2);
    osc.type = "sine";
    osc.frequency.value = Math.max(10, Math.min(4000, freq));
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(0.28, now + effRamp);
    env.gain.setValueAtTime(0.28, now + Math.max(effRamp, dur - effRamp));
    env.gain.linearRampToValueAtTime(0, now + dur);
    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  /**
   * Preview a CW message in the browser using exact settings (tone, ramp, wpm, weights).
   */
  previewMessage(text, settings, onDone = null) {
    this.stopPreview();
    const ctx = this._ensureContext();
    if (!ctx) return;
    const timeline = buildMessageTimeline(text, settings);
    if (timeline.length === 0) {
      if (onDone) onDone();
      return;
    }

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = Math.max(10, Math.min(4000, settings?.tone ?? 600));
    const ramp = Math.max(0.001, Math.min(0.02, (settings?.ramp ?? 5) / 1000));
    let t = ctx.currentTime + 0.02;
    env.gain.setValueAtTime(0, t);

    for (const seg of timeline) {
      const dur = seg.durationMs / 1000;
      if (seg.on) {
        const effRamp = Math.min(ramp, dur / 2);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.28, t + effRamp);
        env.gain.setValueAtTime(0.28, t + Math.max(effRamp, dur - effRamp));
        env.gain.linearRampToValueAtTime(0, t + dur);
      }
      t += dur;
    }

    osc.connect(env);
    env.connect(ctx.destination);
    osc.start();
    osc.stop(t + 0.05);

    const timer = setTimeout(() => {
      this._previewAbort = null;
      if (onDone) onDone();
    }, Math.ceil((t - ctx.currentTime) * 1000) + 60);

    this._previewAbort = () => {
      clearTimeout(timer);
      try { osc.stop(); osc.disconnect(); env.disconnect(); } catch {}
      this._previewAbort = null;
      if (onDone) onDone();
    };
  }

  stopPreview() {
    if (this._previewAbort) this._previewAbort();
  }
}
