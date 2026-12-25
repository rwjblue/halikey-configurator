import { defineConfig } from "astro/config";

const rawBase = process.env.ASTRO_BASE || "/";
const base = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;

export default defineConfig({
  output: "static",
  site: "https://rwjblue.github.io",
  base,
  outDir: "./dist",
  build: {
    assets: "_astro",
  },
});
