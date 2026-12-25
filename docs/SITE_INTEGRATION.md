# Halibut Electronics Site Integration & Deployment Guide

This guide covers how to host and wire the **HaliKey Web Configurator & Simulator** (Pro · MIDI+ · MIDI · Serial) into the live Halibut Electronics web presence (`electronics.halibut.com`, `static.electronics.halibut.com`, `hlbt.us`, and/or `Halibut-Electronics` GitHub Pages).

## Architecture Overview

The app builds to **100% static HTML, CSS, and JS** via Astro (`output: 'static'` → `dist/`):

- No backend API, no server runtime, no UI framework, and no cookies or tracking.
- Set `ASTRO_BASE` at build time (default `/` for root domains, or `/HaliKey-Config` / `/halikey-configurator` for subpath hosting) via `ASTRO_BASE=/your-path npm run build`.
- Optional build-time metadata overrides in [src/lib/site_config.ts](../src/lib/site_config.ts): `PUBLIC_SITE_URL`, `PUBLIC_REPO_URL`, and `PUBLIC_IS_OFFICIAL` (in GitHub Actions, `pages.yml` derives all of these automatically from `actions/configure-pages` and `github.repository`).
- The built `dist/` folder contains everything needed in production (`index.html`, `_astro/`, `assets/`, `schemas/release-schema-v1.json`, `.nojekyll`).

(`tests/`, `docs/`, `src/`, `mise.toml`, and `.github/` are development/CI files and do not need to be uploaded to a static host.)

---

## Hosting Options

### Option 1: Host on `static.electronics.halibut.com` (Matches `HaliKey-Flasher`)

Halibut Electronics already hosts the browser firmware updater as static files at:
`https://static.electronics.halibut.com/HaliKey-Flasher/`

Deploying the configurator alongside it (for example at `https://static.electronics.halibut.com/HaliKey-Pro/` or `/HaliKey-Config/`) keeps all HaliKey browser tools on the same origin:

1. Build with `ASTRO_BASE=/HaliKey-Config npm run build` and upload the contents of `dist/` to the target directory on `static.electronics.halibut.com`.
2. Ensure HTTPS is enabled (required by Chrome/Edge for WebSerial and WebMIDI).
3. Ensure `.js` files are served with `Content-Type: text/javascript` (or `application/javascript`) and `.json` with `application/json` so ES modules load cleanly.
4. Optionally add a redirect on `electronics.halibut.com` (e.g. `https://electronics.halibut.com/halikey-config/` → `https://static.electronics.halibut.com/HaliKey-Pro/`) and a short link on `hlbt.us` (verify HTTPS works on `hlbt.us`, as `https://hlbt.us/...` currently resets TLS while `http://` redirects).

### Option 2: Host on `Halibut-Electronics` GitHub Pages

The repository already includes [.github/workflows/pages.yml](../.github/workflows/pages.yml), which runs `mise run check` (`astro check`, `node --test tests/*.test.ts`, `astro build`) and `mise run stage` to publish `_site/` to GitHub Pages.

1. Transfer or fork the repository into the `Halibut-Electronics` GitHub organization (e.g. `Halibut-Electronics/HaliKey-Configurator`).
2. In GitHub repo settings → **Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger the workflow manually). It publishes to `https://halibut-electronics.github.io/<repo-name>/` (or a custom subdomain such as `config.electronics.halibut.com` via CNAME) and automatically switches to official Halibut Electronics branding with zero code edits.

---

## Linking vs. Embedding in WordPress (`electronics.halibut.com`)

### Recommended: Direct Link (Full-Page Tool)

Just like `HaliKey-Flasher`, linking directly from WordPress pages to the static tool gives users the full viewport and avoids cross-origin iframe permission issues:

- **Product pages** (`https://electronics.halibut.com/product/halikey-pro/` and `https://electronics.halibut.com/product/halikey/`):
  - Link directly to each hardware model using the `?device=` query parameter so product pages land on the exact model:
    - HaliKey Pro: `https://<host>/?device=pro` (or `?device=pro#simulator`)
    - HaliKey MIDI+: `https://<host>/?device=midi-plus`
    - HaliKey MIDI: `https://<host>/?device=midi`
    - HaliKey Serial / v1: `https://<host>/?device=serial` (pinouts, software setup, and simulated `CTS`/`DSR`/`DCD` signal visualizer)
- **Documentation hub** (`https://electronics.halibut.com/docs/`):
  - Add a **HaliKey Pro** section linking to the User Guide PDF, Firmware Flasher, and Web Configurator.
- **HaliKey Pro User's Guide** (`HaliKey Pro User Guide.pdf`):
  - Link from Section 10.3 (*The Serial Console*) and Section 10.5 (*Backing Up Your Settings*) as a browser alternative to CoolTerm/PuTTY/`screen`.

### If Embedding Inside a WordPress Page (`<iframe>`)

WebSerial and WebMIDI are gated by browser Permissions Policy inside iframes. If embedded in `electronics.halibut.com`:

1. Both parent and iframe URLs **must** be served over `https://`.
2. The `<iframe>` tag **must** explicitly delegate hardware permissions:

```html
<iframe
  src="https://static.electronics.halibut.com/HaliKey-Pro/"
  title="HaliKey Pro Configurator and Simulator"
  allow="serial; midi; autoplay"
  style="width: 100%; min-height: 920px; border: 0;"
></iframe>
```

3. Verify neither origin sends a `Permissions-Policy: serial=()` or `X-Frame-Options: DENY` header that would block embedding.

---

## Production Wiring & Branding Checklist

Before publishing as an official Halibut Electronics tool, swap or wire the remaining placeholder/prototype pieces:

### 1. Official Firmware Flasher & Versioned Release Tree
- The Firmware Flasher links in [src/components/ConfiguratorView.astro](../src/components/ConfiguratorView.astro) and [src/components/Modals.astro](../src/components/Modals.astro) point to Halibut Electronics' unified MIDI + Pro updater at `https://halibut-electronics.github.io/HaliKey-Releases/flasher/` (which serves the universal RP2040 + RP2350 `firmware-current.uf2`, `current.json` with SHA-256, `built.js`, and `changelog.html`).
- `ReleaseRegistry` ([src/lib/release_registry.ts](../src/lib/release_registry.ts)) automatically fetches `<releaseBaseUrl>/index.json` (plus `/flasher/current.json` and `built.js`) and pulls `<releaseBaseUrl>/<version>/schema.json` whenever a device connects, showing an *"Update available"* banner when older firmware is detected. See [RELEASE_ARTIFACTS.md](RELEASE_ARTIFACTS.md) for the exact release-tree layout and `window.HALIKEY_CONFIG_BRANDING.releaseBaseUrl` override.

### 2. Halibut Electronics Brand Assets & Fonts
- **Fonts:** The site uses native system sans and monospace font stacks (zero third-party font CDN requests and zero FOUT on reload).
- **Logo & Favicon:** Official Halibut Electronics branding can optionally swap [public/assets/favicon.svg](../public/assets/favicon.svg) or the inline SVG fish mark in [src/components/Header.astro](../src/components/Header.astro).
- **Official vs. Unofficial branding switch:** When hosted under `Halibut-Electronics` on GitHub Pages, served from `*.halibut.com` / `halibut-electronics.github.io`, or built with `PUBLIC_IS_OFFICIAL=1`, official branding activates automatically (hiding the `Unofficial · N1RWJ` pill and top disclaimer banner, and switching Open Graph metadata to `public/assets/og-card-official.png`). You can also override it at runtime via `window.HALIKEY_CONFIG_BRANDING = { official: true };` (matching the pattern in `SmittyHalibut/RPI_Uploader`).

### 3. Starter Presets & Community Sharing
- Review the starter presets in [src/lib/presets_builtin.ts](../src/lib/presets_builtin.ts) (currently using `n6mts` as the example callsign) or add an editable callsign field that substitutes into starter CW memories automatically.
- Update the `$id` in [public/schemas/release-schema-v1.json](../public/schemas/release-schema-v1.json) to match the final production URL where schemas are hosted.
- Optionally add a URL hash / query-string preset loader (e.g. `?preset=<url>` or `#share=<base64>`) so operators on `halibut-electronics.groups.io` can share one-click `/dump` preset links.

---

## Verification Checklist Before Going Live

- [ ] Hosted over HTTPS with valid TLS certificate.
- [ ] `mise run check` (`astro check`, `node --test tests/*.test.ts`, `astro build`) passes with golden `/show` and `/dump` fixtures from shipping firmware.
- [ ] Tested live USB WebSerial connect → `/show` → `/dump` → edit → diff review → write → `/save` → read-back on macOS, Windows, and Linux in Chrome/Edge.
- [ ] Tested graceful degradation in Safari and Firefox (offline presets, `/dump` export/import, and Interactive Simulator all work; clear notice shown for WebSerial).
- [ ] Tested mobile/tablet viewport layout and light/dark theme contrast.
- [ ] Confirmed all outbound links (`User Guide`, `Firmware Flasher`, `Product Page`, `Contact Us`) resolve cleanly without broken TLS or 404s.
