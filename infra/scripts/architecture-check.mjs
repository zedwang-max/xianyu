import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const domainRoot = path.join(root, "packages", "domain", "src");
const forbidden = [
  "fastify",
  "react",
  "drizzle-orm",
  "postgres",
  "bullmq",
  "ioredis",
  "@xianyu/db",
  "@xianyu/queue",
  "@xianyu/platform",
];

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const full = path.join(directory, entry.name);
        return entry.isDirectory() ? files(full) : full.endsWith(".ts") ? [full] : [];
      }),
    )
  ).flat();
}

const violations = [];
for (const file of await files(domainRoot)) {
  const source = await readFile(file, "utf8");
  for (const dependency of forbidden) {
    if (source.includes(`from "${dependency}`) || source.includes(`from '${dependency}`))
      violations.push(`${path.relative(root, file)} imports ${dependency}`);
  }
}
if (violations.length) {
  console.error(violations.join("\n"));
  process.exit(1);
}
console.log("Architecture boundaries are valid");
