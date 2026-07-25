import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../packages/config/src/index.js";
import { healthResponseSchema } from "../../packages/contracts/src/index.js";

describe("build identity contract", () => {
  it("loads and validates the deployed commit", () => {
    expect(loadConfig({ BUILD_COMMIT: "abc123" }).BUILD_COMMIT).toBe("abc123");
    expect(loadConfig({}).BUILD_COMMIT).toBe("development");
  });

  it("requires the commit in health responses", () => {
    expect(
      healthResponseSchema.parse({
        status: "ok",
        service: "api",
        timestamp: new Date().toISOString(),
        build: { commit: "abc123" },
      }).build.commit,
    ).toBe("abc123");
  });

  it("passes one BUILD_COMMIT to every service image and runtime", async () => {
    const compose = await readFile("infra/docker-compose.yml", "utf8");
    expect(compose.match(/BUILD_COMMIT: \$\{BUILD_COMMIT:-development\}/g)).toHaveLength(6);

    for (const service of ["api", "worker", "web"]) {
      const dockerfile = await readFile(`infra/docker/${service}.Dockerfile`, "utf8");
      expect(dockerfile).toContain("ARG BUILD_COMMIT=development");
      expect(dockerfile).toContain("org.opencontainers.image.revision=$BUILD_COMMIT");
    }
  });

  it("exposes API, Web, and Worker build identities", async () => {
    const [api, web, worker] = await Promise.all([
      readFile("apps/api/src/app.ts", "utf8"),
      readFile("apps/web/src/main.tsx", "utf8"),
      readFile("apps/worker/src/main.ts", "utf8"),
    ]);

    expect(api).toContain("build: { commit: config.BUILD_COMMIT }");
    expect(web).toContain('id="build-identity"');
    expect(worker).toContain("buildCommit: config.BUILD_COMMIT");
  });
});
