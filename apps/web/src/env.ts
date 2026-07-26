interface ViteEnvironment {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_BUILD_COMMIT?: string;
}

function readEnvironment(): ViteEnvironment {
  return import.meta.env as ViteEnvironment;
}

const configuredApiBaseUrl = readEnvironment().VITE_API_BASE_URL;
export const apiBaseUrl =
  configuredApiBaseUrl ??
  (window.location.hostname.endsWith(".ts.net") ? "" : "http://127.0.0.1:3000");
export const buildCommit = readEnvironment().VITE_BUILD_COMMIT ?? "development";
