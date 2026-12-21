# Halibut Electronics Site Integration & Deployment Guide

This guide covers how to host and wire the **HaliKey Pro Web Configurator & Simulator** into the live Halibut Electronics web presence (`electronics.halibut.com`, `static.electronics.halibut.com`, `hlbt.us`, and/or `Halibut-Electronics` GitHub Pages).

## Architecture Overview

The app is intentionally **zero-build and 100% static**:

- No bundler, no npm runtime dependencies, no backend API, and no cookies or tracking.
- All asset and module imports use relative `./` paths, so the app runs cleanly from a root domain (`/`) **or** any subpath (such as `/HaliKey-Pro/` or `/halikey-pro-configurator/`).
- Only these four paths are required in production:

```text
index.html
assets/
styles/app.css
src/
schemas/halikey-pro-preset-v1.json
.nojekyll   (if hosted on GitHub Pages)
```

(`tests/`, `docs/`, `mise.toml`, and `.github/` are development/CI files and do not need to be uploaded to a static host.)

---

## Hosting Options

### Option 1: Host on `static.electronics.halibut.com` (Matches `HaliKey-Flasher`)

Halibut Electronics already hosts the browser firmware updater as static files at:
`https://static.electronics.halibut.com/HaliKey-Flasher/`

Deploying the configurator alongside it (for example at `https://static.electronics.halibut.com/HaliKey-Pro/` or `/HaliKey-Config/`) keeps all HaliKey browser tools on the same origin:

1. Upload `index.html`, `styles/`, `src/`, and `schemas/` to the target directory on `static.electronics.halibut.com`.
2. Ensure HTTPS is enabled (required by Chrome/Edge for WebSerial and WebMIDI).
3. Ensure `.js` files are served with `Content-Type: text/javascript` (or `application/javascript`) and `.json` with `application/json` so ES modules load cleanly.
4. Optionally add a redirect on `electronics.halibut.com` (e.g. `https://electronics.halibut.com/halikey-config/` → `https://static.electronics.halibut.com/HaliKey-Pro/`) and a short link on `hlbt.us` (verify HTTPS works on `hlbt.us`, as `https://hlbt.us/...` currently resets TLS while `http://` redirects).

### Option 2: Host on `Halibut-Electronics` GitHub Pages

The repository already includes [.github/workflows/pages.yml](../.github/workflows/pages.yml), which runs `node --test` and publishes only the static runtime files (`index.html`, `styles/`, `src/`, `schemas/`, `.nojekyll`) to GitHub Pages.

1. Transfer or fork the repository into the `Halibut-Electronics` GitHub organization (e.g. `Halibut-Electronics/HaliKey-Pro-Configurator`).
2. In GitHub repo settings → **Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger the workflow manually). It publishes to `https://halibut-electronics.github.io/<repo-name>/` (or a custom subdomain such as `config.electronics.halibut.com` via CNAME).

---

## Linking vs. Embedding in WordPress (`electronics.halibut.com`)

### Recommended: Direct Link (Full-Page Tool)

Just like `HaliKey-Flasher`, linking directly from WordPress pages to the static tool gives users the full viewport and avoids cross-origin iframe permission issues:

- **Product pages** (`https://electronics.halibut.com/product/halikey-pro/` and `https://electronics.halibut.com/product/halikey/`):
  - Link directly to each hardware model using the `?device=` query parameter so product pages land on the exact model:
    - HaliKey Pro: `https://<host>/?device=pro` (or `?device=pro#simulator`)
    - HaliKey MIDI+: `https://<host>/?device=midi-plus`
    - HaliKey MIDI: `https://<host>/?device=midi`
    - HaliKey Serial / v1: `https://<host>/?device=serial` (pinouts, software setup, and live `CTS`/`DSR`/`DCD` visualizer)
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
- The Firmware Flasher links in [index.html](../index.html) point to Halibut Electronics' unified MIDI + Pro updater at `https://halibut-electronics.github.io/HaliKey-Firmware/flasher/` (which serves the universal RP2040 + RP2350 `firmware-current.uf2`, `built.js`, and `changelog.html`).
- `ReleaseRegistry` ([src/release_registry.js](../src/release_registry.js)) automatically fetches `<releaseBaseUrl>/index.json` (plus `built.js`) and pulls `<releaseBaseUrl>/<version>/schema.json` whenever a device connects, showing an *"Update available"* banner when older firmware is detected. See [RELEASE_ARTIFACTS.md](RELEASE_ARTIFACTS.md) for the exact release-tree layout and `window.HALIKEY_CONFIG_BRANDING.releaseBaseUrl` override.

### 2. Halibut Electronics Brand Assets & Fonts
- **Fonts:** [index.html](../index.html) currently loads `Raleway` and `JetBrains Mono` from Google Fonts (`fonts.googleapis.com`). To eliminate third-party CDN calls (matching Halibut's self-hosted static ethos), bundle WOFF2 font files locally under `assets/fonts/` or use the site's self-hosted font stack.
- **Logo & Favicon:** Add Halibut Electronics' official favicon (`cropped-Fish-512x512-clear`) and optionally swap the inline SVG fish mark in [index.html](../index.html) with the official vector artwork.
- **Official vs. Unofficial branding switch:** By default, the app displays an **`Unofficial · N1RWJ`** header pill, top disclaimer banner, and community footer stating it is not affiliated with or endorsed by Halibut Electronics. When deployed officially by Halibut Electronics, load a one-line `branding.js` setting `window.HALIKEY_CONFIG_BRANDING = { official: true };` (matching the pattern in `SmittyHalibut/RPI_Uploader`) to hide the unofficial notice and switch to official Halibut Electronics branding without editing app code.

### 3. Production UX: Physical Device vs. Virtual Simulator
- Right now, **Connect Virtual HaliKey Pro** sits next to **Connect over USB…** so you can exercise the full read/diff/write flow before hardware arrives.
- For production visitors:
  - Keep the **Interactive Simulator** tab prominent (it is an awesome interactive try-before-you-buy demo on the product page!).
  - Consider labeling the virtual connection button **"Try Demo (Virtual HaliKey Pro)"** or moving it into a subtle helper link when a user doesn't have a unit plugged in yet, so owners immediately see **Connect over USB…** as the primary action.

### 4. Starter Presets & Community Sharing
- Review the starter presets in [src/presets_builtin.js](../src/presets_builtin.js) (currently using `n6mts` as the example callsign) or add an editable callsign field that substitutes into starter CW memories automatically.
- Update the `$id` in [schemas/halikey-preset-v1.json](../schemas/halikey-preset-v1.json) and [schemas/release-schema-v1.json](../schemas/release-schema-v1.json) to match the final production URL where schemas are hosted.
- Optionally add a URL hash / query-string preset loader (e.g. `?preset=<url>` or `#share=<base64>`) so operators on `halibut-electronics.groups.io` can share one-click preset links.

---

## Verification Checklist Before Going Live

- [ ] Hosted over HTTPS with valid TLS certificate.
- [ ] `node --test tests/*.test.mjs` passes with golden `/show` and `/dump` fixtures from shipping firmware.
- [ ] Tested live USB WebSerial connect → `/show` → `/dump` → edit → diff review → write → `/save` → read-back on macOS, Windows, and Linux in Chrome/Edge.
- [ ] Tested graceful degradation in Safari and Firefox (offline presets, `/dump` export/import, and Interactive Simulator all work; clear notice shown for WebSerial).
- [ ] Tested mobile/tablet viewport layout and light/dark theme contrast.
- [ ] Confirmed all outbound links (`User Guide`, `Firmware Flasher`, `Product Page`, `Contact Us`) resolve cleanly without broken TLS or 404s.
