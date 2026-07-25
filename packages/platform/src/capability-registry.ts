import type { PlatformAdapter } from "./ports/platform-adapter.js";
import { ManualExportAdapter } from "./adapters/manual-export-adapter.js";
import { UnavailablePlatformAdapter } from "./adapters/unavailable-platform-adapter.js";

export class PlatformAdapterRegistry {
  readonly #adapters = new Map<string, PlatformAdapter>();

  constructor(
    adapters: readonly PlatformAdapter[] = [
      new UnavailablePlatformAdapter(),
      new ManualExportAdapter(),
    ],
  ) {
    for (const adapter of adapters) {
      if (this.#adapters.has(adapter.id)) {
        throw new Error(`Duplicate platform adapter: ${adapter.id}`);
      }
      this.#adapters.set(adapter.id, adapter);
    }
  }

  get(adapterId: string): PlatformAdapter {
    return this.#adapters.get(adapterId) ?? this.#adapters.get("unavailable")!;
  }

  list(): readonly PlatformAdapter[] {
    return [...this.#adapters.values()];
  }
}
