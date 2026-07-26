import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

async function taskContracts(root: "active" | "completed") {
  const directory = join("tasks", root);
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  return Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => readFile(join(directory, entry.name, "task.yaml"), "utf8")),
  );
}

describe("task governance contract", () => {
  it("requires approval markers on every active and completed task contract", async () => {
    const contracts = await Promise.all([taskContracts("active"), taskContracts("completed")]);

    expect(contracts.flat().length).toBeGreaterThan(0);
    for (const contract of contracts.flat()) {
      expect(contract).toMatch(/^approved-by:\s*\S+/m);
    }
  });

  it("wires hash and task-history gates into CI", async () => {
    const [packageJson, ci, hashGate, taskGate] = await Promise.all([
      readFile("package.json", "utf8"),
      readFile(".github/workflows/ci.yml", "utf8"),
      readFile("infra/scripts/check-doc-git-hashes.mjs", "utf8"),
      readFile("infra/scripts/check-task-contract-commits.mjs", "utf8"),
    ]);

    expect(packageJson).toContain('"governance:check"');
    expect(ci).toContain("fetch-depth: 0");
    expect(ci).toContain("corepack pnpm governance:check");
    expect(hashGate).toContain('["cat-file", "-e", `${hash}^{commit}`]');
    expect(taskGate).toContain('"R100"');
  });

  it("ignores generated Playwright CLI state", async () => {
    const gitignore = await readFile(".gitignore", "utf8");

    expect(gitignore).toMatch(/^\.playwright-cli\/$/m);
  });
});
