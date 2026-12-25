import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_REPO_URL,
  DEFAULT_SITE_URL,
  isOfficialHostname,
  isOfficialOwner,
  resolveSiteConfig,
} from "../src/lib/site_config.ts";

test("isOfficialOwner and isOfficialHostname detect Halibut Electronics origins safely", () => {
  assert.equal(isOfficialOwner("Halibut-Electronics"), true);
  assert.equal(isOfficialOwner("halibut-electronics"), true);
  assert.equal(isOfficialOwner("rwjblue"), false);

  assert.equal(isOfficialHostname("halibut-electronics.github.io"), true);
  assert.equal(isOfficialHostname("electronics.halibut.com"), true);
  assert.equal(isOfficialHostname("static.electronics.halibut.com"), true);
  assert.equal(isOfficialHostname("halibut.com"), true);
  assert.equal(isOfficialHostname("rwjblue.github.io"), false);
  assert.equal(isOfficialHostname("evilhalibut.com"), false);
  assert.equal(isOfficialHostname("localhost"), false);
});

test("resolveSiteConfig switches automatically when built under Halibut-Electronics", () => {
  const personal = resolveSiteConfig({
    GITHUB_REPOSITORY_OWNER: "rwjblue",
    GITHUB_REPOSITORY: "rwjblue/halikey-configurator",
  });
  assert.equal(personal.isOfficial, false);
  assert.equal(personal.repoUrl, DEFAULT_REPO_URL);
  assert.equal(personal.siteUrl, DEFAULT_SITE_URL);

  const transferred = resolveSiteConfig({
    GITHUB_REPOSITORY_OWNER: "Halibut-Electronics",
    GITHUB_REPOSITORY: "Halibut-Electronics/HaliKey-Config",
    PUBLIC_SITE_URL: "https://halibut-electronics.github.io/HaliKey-Config",
  });
  assert.equal(transferred.isOfficial, true);
  assert.equal(transferred.repoUrl, "https://github.com/Halibut-Electronics/HaliKey-Config");
  assert.equal(transferred.siteUrl, "https://halibut-electronics.github.io/HaliKey-Config/");

  const forcedUnofficial = resolveSiteConfig({
    GITHUB_REPOSITORY_OWNER: "Halibut-Electronics",
    PUBLIC_IS_OFFICIAL: "false",
  });
  assert.equal(forcedUnofficial.isOfficial, false);

  // GITHUB_REPOSITORY derives fallback siteUrl when PUBLIC_SITE_URL is omitted
  const derivedSite = resolveSiteConfig({
    GITHUB_REPOSITORY_OWNER: "Halibut-Electronics",
    GITHUB_REPOSITORY: "Halibut-Electronics/HaliKey-Configurator",
  });
  assert.equal(derivedSite.siteUrl, "https://halibut-electronics.github.io/HaliKey-Configurator/");
});
