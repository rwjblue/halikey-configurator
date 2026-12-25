/**
 * Build-time and runtime site/branding identity helpers.
 *
 * Automatically switches from the "Unofficial · N1RWJ" prototype banner/links to
 * official Halibut Electronics branding when:
 *   - Built under the `Halibut-Electronics` GitHub organization (via GitHub Actions),
 *   - Built with `PUBLIC_IS_OFFICIAL=true`,
 *   - Served from `*.halibut.com` or `halibut-electronics.github.io` at runtime, or
 *   - Configured via `window.HALIKEY_CONFIG_BRANDING = { official: true }`.
 */

export const DEFAULT_REPO_URL = "https://github.com/rwjblue/halikey-configurator";
export const DEFAULT_SITE_URL = "https://rwjblue.github.io/halikey-configurator/";

export function isOfficialOwner(owner: string | null | undefined): boolean {
  return String(owner || "").trim().toLowerCase() === "halibut-electronics";
}

export function isOfficialHostname(hostname: string | null | undefined): boolean {
  const h = String(hostname || "").trim().toLowerCase();
  return h === "halibut-electronics.github.io" || h === "halibut.com" || h.endsWith(".halibut.com");
}

function normalizeSiteUrl(raw: string): string {
  const trimmed = String(raw || DEFAULT_SITE_URL).trim();
  return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
}

export interface ResolvedSiteConfig {
  isOfficial: boolean;
  repoUrl: string;
  siteUrl: string;
}

export function resolveSiteConfig(env: Record<string, string | boolean | undefined> = {}): ResolvedSiteConfig {
  const explicitOfficial = String(env.PUBLIC_IS_OFFICIAL ?? "").trim().toLowerCase();
  const isOfficial = explicitOfficial === "true"
    ? true
    : explicitOfficial === "false"
      ? false
      : isOfficialOwner(String(env.GITHUB_REPOSITORY_OWNER || ""));

  const ghRepo = String(env.GITHUB_REPOSITORY || "").trim();
  const repoUrl = String(env.PUBLIC_REPO_URL || "").trim() ||
    (ghRepo ? `https://github.com/${ghRepo}` : DEFAULT_REPO_URL);

  let derivedSiteUrl = DEFAULT_SITE_URL;
  if (ghRepo.includes("/")) {
    const [owner, repo] = ghRepo.split("/", 2);
    if (owner && repo) {
      derivedSiteUrl = `https://${owner.toLowerCase()}.github.io/${repo}/`;
    }
  }
  const siteUrl = normalizeSiteUrl(String(env.PUBLIC_SITE_URL || "").trim() || derivedSiteUrl);

  return { isOfficial, repoUrl, siteUrl };
}

export function getBuildSiteConfig(): ResolvedSiteConfig {
  const metaEnv = (typeof import.meta !== "undefined" && (import.meta as any).env) || {};
  const procEnv = (globalThis as any).process?.env || {};
  return resolveSiteConfig({
    PUBLIC_IS_OFFICIAL: metaEnv.PUBLIC_IS_OFFICIAL ?? procEnv.PUBLIC_IS_OFFICIAL,
    PUBLIC_REPO_URL: metaEnv.PUBLIC_REPO_URL ?? procEnv.PUBLIC_REPO_URL,
    PUBLIC_SITE_URL: metaEnv.PUBLIC_SITE_URL ?? procEnv.PUBLIC_SITE_URL,
    GITHUB_REPOSITORY_OWNER: procEnv.GITHUB_REPOSITORY_OWNER,
    GITHUB_REPOSITORY: procEnv.GITHUB_REPOSITORY,
  });
}
