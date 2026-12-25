/**
 * Versioned firmware release artifact loader for HaliKey Pro / MIDI+ / MIDI.
 *
 * When a user connects a device running an older or newer firmware version
 * (e.g. "2026-12-17.0", "2027-02-01.0"), this registry pulls that release's
 * schema.json (and optional WASM simulator metadata) from the Halibut
 * Electronics release tree, falling back cleanly to bundled built-in schemas
 * when offline or before remote artifacts are published.
 *
 * Pure DOM-free module (pass custom fetchImpl in tests).
 */

import { DEFAULT_FIRMWARE_VERSION, DEVICE_PROFILES } from "./model.ts";

export const DEFAULT_RELEASE_BASE_URL = "https://halibut-electronics.github.io/HaliKey-Releases/releases";
export const DEFAULT_FLASHER_BASE_URL = "https://halibut-electronics.github.io/HaliKey-Releases/flasher";

/**
 * Bundled built-in release schemas used offline and as fallbacks until
 * Halibut Electronics publishes per-release schema.json files in the release tree.
 */
export const BUNDLED_RELEASES = Object.freeze({
  [DEFAULT_FIRMWARE_VERSION]: Object.freeze({
    schema: "halikey-release-schema-v1",
    version: DEFAULT_FIRMWARE_VERSION,
    label: `${DEFAULT_FIRMWARE_VERSION} (Unified Pro + MIDI/MIDI+)`,
    notes: "Unified HaliKey firmware covering HaliKey Pro, HaliKey MIDI+, and HaliKey MIDI.",
    legacy: false,
    artifacts: {
      uf2: `${DEFAULT_FLASHER_BASE_URL}/firmware-current.uf2`,
      wasm: null,
      js: null,
    },
    devices: {
      pro: {
        settings: DEVICE_PROFILES.pro.settings,
        digitalInputs: DEVICE_PROFILES.pro.digitalInputs,
        knobInputs: DEVICE_PROFILES.pro.knobInputs,
        defaultOverrides: DEVICE_PROFILES.pro.defaultOverrides,
      },
      "midi-plus": {
        settings: DEVICE_PROFILES["midi-plus"].settings,
        digitalInputs: DEVICE_PROFILES["midi-plus"].digitalInputs,
        knobInputs: DEVICE_PROFILES["midi-plus"].knobInputs,
        defaultOverrides: DEVICE_PROFILES["midi-plus"].defaultOverrides,
      },
      midi: {
        settings: DEVICE_PROFILES.midi.settings,
        digitalInputs: DEVICE_PROFILES.midi.digitalInputs,
        knobInputs: DEVICE_PROFILES.midi.knobInputs,
        defaultOverrides: DEVICE_PROFILES.midi.defaultOverrides,
      },
    },
  }),
  "original-midi": Object.freeze({
    schema: "halikey-release-schema-v1",
    version: "original-midi",
    label: "Original HaliKey MIDI Firmware (Pre-2026-12)",
    notes: "Original HaliKey MIDI firmware before the unified rewrite (no stored CW messages or /map). Upgrade via the Firmware Updater for full unified features.",
    legacy: true,
    artifacts: {
      uf2: null,
      wasm: null,
      js: null,
    },
    devices: {
      midi: {
        settings: ["ptttip", "timing", "led"],
        digitalInputs: ["paddle-tip", "paddle-ring"],
        knobInputs: [],
        defaultOverrides: { ptttip: true, timing: false, led: true },
      },
    },
  }),
});

export function normalizeReleaseBaseUrl(url) {
  return String(url || DEFAULT_RELEASE_BASE_URL).replace(/\/+$/, "");
}

/**
 * Compare two YYYY-MM-DD.N firmware version strings.
 * Returns >0 if a > b, <0 if a < b, 0 if equal, or null if non-comparable.
 */
export function compareFirmwareVersions(a, b) {
  const re = /^(\d{4})-(\d{2})-(\d{2})(?:\.(\d+))?$/;
  const ma = re.exec(String(a || "").trim());
  const mb = re.exec(String(b || "").trim());
  if (!ma || !mb) return null;
  for (let i = 1; i <= 4; i++) {
    const na = Number(ma[i] || 0);
    const nb = Number(mb[i] || 0);
    if (na !== nb) return na - nb;
  }
  return 0;
}

export function isValidReleaseSchema(raw) {
  return Boolean(
    raw &&
    typeof raw === "object" &&
    raw.schema === "halikey-release-schema-v1" &&
    typeof raw.version === "string" &&
    raw.devices &&
    typeof raw.devices === "object"
  );
}

export class ReleaseRegistry {
  releaseBaseUrl: any;
  flasherBaseUrl: any;
  fetchImpl: any;
  _schemaCache: any;
  _indexCache: any;
  _latestVersion: any;
  _currentManifest: any;

  constructor({
    releaseBaseUrl = DEFAULT_RELEASE_BASE_URL,
    flasherBaseUrl = DEFAULT_FLASHER_BASE_URL,
    fetchImpl = null,
  } = {}) {
    this.releaseBaseUrl = normalizeReleaseBaseUrl(releaseBaseUrl);
    this.flasherBaseUrl = normalizeReleaseBaseUrl(flasherBaseUrl);
    this.fetchImpl = fetchImpl || (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
    this._schemaCache = new Map();
    this._indexCache = null;
    this._latestVersion = DEFAULT_FIRMWARE_VERSION;
    this._currentManifest = null;
  }

  /**
   * Attempt to fetch <releaseBaseUrl>/index.json and <flasherBaseUrl>/built.js
   * to discover published historical releases and the current latest version.
   */
  async loadIndex() {
    if (this._indexCache) return this._indexCache;

    const bundledList = Object.values(BUNDLED_RELEASES).map((r) => ({
      version: r.version,
      label: r.label,
      legacy: Boolean(r.legacy),
      source: "bundled",
    }));

    let remoteReleases = [];
    let latest = DEFAULT_FIRMWARE_VERSION;
    let source = "bundled";

    if (this.fetchImpl) {
      // 1. Try <releaseBaseUrl>/index.json
      try {
        const res = await this.fetchImpl(`${this.releaseBaseUrl}/index.json`, { cache: "no-cache" });
        if (res.ok) {
          const json = await res.json();
          if (typeof json.latest === "string" && json.latest.trim()) {
            latest = json.latest.trim();
          }
          if (Array.isArray(json.releases)) {
            remoteReleases = json.releases
              .filter((r) => r && typeof r.version === "string")
              .map((r) => ({
                version: r.version,
                label: r.label || r.version,
                legacy: Boolean(r.legacy),
                hasWasm: Boolean(r.artifacts?.wasm),
                source: "remote",
              }));
            source = "remote";
          }
        }
      } catch {
        // Offline or release tree not published yet — fall back silently
      }

      // 2. Check <flasherBaseUrl>/current.json ({ name, commit, file, sha256, built })
      let gotCurrent = false;
      try {
        const res = await this.fetchImpl(`${this.flasherBaseUrl}/current.json`, { cache: "no-cache" });
        if (res.ok) {
          const json = await res.json();
          if (json && typeof json === "object") {
            this._currentManifest = {
              name: typeof json.name === "string" ? json.name.trim() : null,
              commit: typeof json.commit === "string" ? json.commit.trim() : null,
              file: typeof json.file === "string" ? json.file.trim() : null,
              sha256: typeof json.sha256 === "string" ? json.sha256.trim().toLowerCase() : null,
              built: typeof json.built === "string" ? json.built.trim() : null,
            };
            if (source === "bundled" && this._currentManifest.name) {
              latest = this._currentManifest.name;
            }
            gotCurrent = Boolean(this._currentManifest.name);
          }
        }
      } catch {
        // Offline or current.json unavailable — fall back to built.js
      }

      // 3. Fallback: check <flasherBaseUrl>/built.js (document.write("2026-12-21.0");)
      if (source === "bundled" && !gotCurrent) {
        try {
          const res = await this.fetchImpl(`${this.flasherBaseUrl}/built.js`, { cache: "no-cache" });
          if (res.ok) {
            const txt = await res.text();
            const m = txt.match(/document\.write\(["']([^"']+)["']\)/);
            if (m && m[1]) latest = m[1].trim();
          }
        } catch {
          // Offline or CORS blocked
        }
      }
    }

    // Merge remote + bundled without duplicates (remote wins)
    const seen = new Set();
    const merged = [];
    for (const entry of [...remoteReleases, ...bundledList]) {
      if (seen.has(entry.version)) continue;
      seen.add(entry.version);
      merged.push(entry);
    }

    this._latestVersion = latest;
    // Refresh cached release entries so updateAvailable/latestVersion stay accurate after async loadIndex()
    for (const cached of this._schemaCache.values()) {
      const compareVer = cached.source === "bundled-fallback" ? cached.requestedVersion : cached.resolvedVersion;
      cached.latestVersion = latest;
      cached.updateAvailable = cached.requestedVersion === "original-midi" || this._isOlderThanLatest(compareVer);
    }
    this._indexCache = { latest, releases: merged, source };
    return this._indexCache;
  }

  getLatestVersion() {
    return this._latestVersion;
  }

  getDefaultUf2Url() {
    return `${this.flasherBaseUrl}/firmware-current.uf2`;
  }

  getCurrentManifest() {
    return this._currentManifest;
  }

  /**
   * Resolve schema & optional simulator artifacts for a specific firmware version.
   * Tries <releaseBaseUrl>/<version>/schema.json first, then falls back to bundled.
   */
  async resolveRelease(version, { legacy = false } = {}) {
    const isLegacy = legacy || version === "legacy-midi" || version === "original-midi";
    const requested = isLegacy
      ? "original-midi"
      : (String(version || "").trim() || DEFAULT_FIRMWARE_VERSION);
    if (this._schemaCache.has(requested)) {
      const cached = this._schemaCache.get(requested);
      const compareVer = cached.source === "bundled-fallback" ? cached.requestedVersion : cached.resolvedVersion;
      cached.latestVersion = this._latestVersion;
      cached.updateAvailable = isLegacy || this._isOlderThanLatest(compareVer);
      return cached;
    }

    // Try remote release tree first for non-legacy versions
    if (!isLegacy && this.fetchImpl) {
      const url = `${this.releaseBaseUrl}/${encodeURIComponent(requested)}/schema.json`;
      try {
        const res = await this.fetchImpl(url, { cache: "no-cache" });
        if (res.ok) {
          const json = await res.json();
          if (isValidReleaseSchema(json)) {
            const entry = {
              requestedVersion: requested,
              resolvedVersion: json.version,
              source: "remote",
              url,
              schema: json,
              updateAvailable: this._isOlderThanLatest(json.version),
              latestVersion: this._latestVersion,
            };
            this._schemaCache.set(requested, entry);
            return entry;
          }
        }
      } catch {
        // Fall through to bundled fallback
      }
    }

    // Exact bundled match?
    if (BUNDLED_RELEASES[requested]) {
      const schema = BUNDLED_RELEASES[requested];
      const entry = {
        requestedVersion: requested,
        resolvedVersion: schema.version,
        source: "bundled",
        url: null,
        schema,
        updateAvailable: isLegacy || this._isOlderThanLatest(schema.version),
        latestVersion: this._latestVersion,
      };
      this._schemaCache.set(requested, entry);
      return entry;
    }

    // Unknown/older/newer version not yet in release tree -> graceful fallback to latest bundled
    const fallback = BUNDLED_RELEASES[DEFAULT_FIRMWARE_VERSION];
    const entry = {
      requestedVersion: requested,
      resolvedVersion: fallback.version,
      source: "bundled-fallback",
      url: `${this.releaseBaseUrl}/${encodeURIComponent(requested)}/schema.json`,
      schema: fallback,
      updateAvailable: this._isOlderThanLatest(requested),
      latestVersion: this._latestVersion,
    };
    this._schemaCache.set(requested, entry);
    return entry;
  }

  _isOlderThanLatest(version) {
    const cmp = compareFirmwareVersions(version, this._latestVersion);
    return cmp !== null && cmp < 0;
  }
}
