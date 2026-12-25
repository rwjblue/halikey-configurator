import { defineConfig } from "astro/config";

const rawBase = process.env.ASTRO_BASE || "/";
const base = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
const siteOrigin = (() => {
  try {
    return new URL(process.env.PUBLIC_SITE_URL || "https://rwjblue.github.io").origin;
  } catch {
    return "https://rwjblue.github.io";
  }
})();

export default defineConfig({
  output: "static",
  site: siteOrigin,
  base,
  outDir: "./dist",
  build: {
    assets: "_astro",
  },
});
