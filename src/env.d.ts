/// <reference types="astro/client" />

interface HaliKeyBrandingConfig {
  official?: boolean;
  repoUrl?: string;
  subtitle?: string;
  title?: string;
  releaseBaseUrl?: string;
  flasherBaseUrl?: string;
}

interface Navigator {
  serial?: any;
}

interface Window {
  showDirectoryPicker?: (options?: any) => Promise<any>;
  HALIKEY_CONFIG_BRANDING?: HaliKeyBrandingConfig;
}

declare module "node:test" {
  const test: any;
  export default test;
}

declare module "node:assert/strict" {
  const assert: any;
  export default assert;
}
