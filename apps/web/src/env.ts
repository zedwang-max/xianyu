interface ViteEnvironment {
  readonly VITE_API_BASE_URL?: string;
}

function readEnvironment(): ViteEnvironment {
  return import.meta.env as ViteEnvironment;
}

export const apiBaseUrl = readEnvironment().VITE_API_BASE_URL ?? "http://127.0.0.1:3000";
