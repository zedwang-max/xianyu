import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

type ExportTarget = {
  types: string;
  development: string;
  default: string;
};

type PackageManifest = {
  exports: Record<string, string | ExportTarget>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
};

const runtimePackages = [
  "config",
  "contracts",
  "db",
  "domain",
  "observability",
  "platform",
  "queue",
];

async function readManifest(path: string): Promise<PackageManifest> {
  return JSON.parse(await readFile(path, "utf8")) as PackageManifest;
}

describe("production runtime contract", () => {
  it.each(runtimePackages)(
    "resolves @xianyu/%s from source in development and dist by default",
    async (packageName) => {
      const manifest = await readManifest(`packages/${packageName}/package.json`);
      const rootExport = manifest.exports["."];

      expect(rootExport).toMatchObject({
        types: "./src/index.ts",
        development: "./src/index.ts",
        default: "./dist/index.js",
      });
    },
  );

  it("keeps development commands on the explicit development condition", async () => {
    for (const app of ["api", "worker"]) {
      const manifest = await readManifest(`apps/${app}/package.json`);
      expect(manifest.scripts?.dev).toContain("--conditions=development");
    }
  });

  it("declares direct domain dependencies where domain is imported", async () => {
    for (const packagePath of ["apps/worker/package.json", "packages/db/package.json"]) {
      const manifest = await readManifest(packagePath);
      expect(manifest.dependencies?.["@xianyu/domain"]).toBe("workspace:*");
    }
  });

  it("gates API and Worker startup on successful migrations", async () => {
    const compose = await readFile("infra/docker-compose.yml", "utf8");

    expect(compose).toContain("migrate:");
    expect(compose).toContain('command: ["node", "packages/db/dist/migrate.js"]');
    expect(compose.match(/migrate: \{ condition: service_completed_successfully \}/g)).toHaveLength(
      2,
    );
  });
});
