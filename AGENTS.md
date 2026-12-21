# HaliKey Pro Web Configurator

Zero-build static web application (HTML, CSS, native ES modules) for configuring and simulating the Halibut Electronics HaliKey Pro.

## Constraints

- Keep the runtime zero-build and dependency-free (`index.html`, `styles/`, `src/`). Any static file server or GitHub Pages deployment must serve the repository root directly.
- Keep pure logic modules (`src/model.js`, `src/cli_protocol.js`, `src/presets_builtin.js`, `src/sim/morse.js`, `src/sim/virtual_device.js`) DOM-free so they run cleanly under `node --test`.
- Keep all serial commands, ranges, defaults, and menu labels aligned with the HaliKey Pro User's Guide and real hardware output once verified.
- Record notable user-facing changes in `CHANGELOG.md` under ISO date headings (`## YYYY-MM-DD`, newest first) rather than SemVer versions, since the site deploys continuously from `main`.

## Commands

- `mise run check` — run JS syntax checks (`lint`) and Node unit tests (`test`).
- `mise run test` — run all Node unit tests (`node --test tests/*.test.mjs`).
- `mise run serve` — serve locally at `http://127.0.0.1:4173`.
- `mise run stage` — stage the static deployment files into `_site/`.
