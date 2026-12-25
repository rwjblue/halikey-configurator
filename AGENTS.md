# HaliKey Web Configurator & Simulator

Static Astro + modular TypeScript web application for configuring and simulating Halibut Electronics HaliKey devices (Pro, MIDI+, MIDI, and Serial).

## Architecture & Constraints

- **Static output:** Built with Astro (`output: 'static'`) into `dist/` (zero runtime server, zero UI framework). Single static app shell preserves live WebSerial, WebMIDI, and WebAudio connections across History API (`pushState` / `popstate`) navigation.
- **Canonical device catalog:** Device metadata (`name`, `productUrl`, `userGuideUrl`, capabilities, defaults, SVG references) lives in `src/data/devices/*.json` with reusable standalone SVGs in `src/assets/devices/*.svg`.
- **Native `/dump` presets:** User presets export, import, copy, and store locally as native HaliKey `/dump` text (with optional `# Name:` / `# Device:` / `# Description:` comments).
- **Pure logic modules:** Keep `src/lib/{model,cli_protocol,presets_builtin,release_registry,flasher,transport}.ts` and `src/lib/sim/*.ts` DOM-free so they run directly under Node 26 `node --test`.
- **Changelog:** Record notable user-facing changes in `CHANGELOG.md` under ISO date headings (`## YYYY-MM-DD`, newest first) rather than SemVer versions, since the site deploys continuously from `main`.

## Commands

- `mise run check` — run `astro check` (`lint`), Node unit tests (`test`), and `astro build` (`build`).
- `mise run test` — run all Node unit tests (`node --test tests/*.test.ts`).
- `mise run serve` — run the Astro dev server at `http://127.0.0.1:4173`.
- `mise run stage` — build with `ASTRO_BASE=/halikey-configurator` and stage into `_site/` for GitHub Pages.
