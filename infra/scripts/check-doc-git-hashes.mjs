import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const documentExtensions = new Set([".json", ".md", ".mdx", ".txt", ".yaml", ".yml"]);
const commitLikeHash = /(?<![0-9A-Fa-f])([0-9A-Fa-f]{12,40})(?![0-9A-Fa-f])/g;

const trackedDocuments = execFileSync("git", ["ls-files", "-z", "--", "docs", "tasks"], {
  encoding: "utf8",
})
  .split("\0")
  .filter((path) => path && documentExtensions.has(extname(path).toLowerCase()));

const references = new Map();
for (const path of trackedDocuments) {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const match of line.matchAll(commitLikeHash)) {
      const hash = match[1];
      if (!/[A-Fa-f]/.test(hash)) {
        continue;
      }
      const locations = references.get(hash) ?? [];
      locations.push(`${path}:${index + 1}`);
      references.set(hash, locations);
    }
  });
}

const invalid = [];
for (const [hash, locations] of [...references.entries()].sort(([left], [right]) =>
  left.localeCompare(right),
)) {
  const result = spawnSync("git", ["cat-file", "-e", `${hash}^{commit}`], {
    stdio: "ignore",
  });
  if (result.status !== 0) {
    invalid.push({ hash, locations });
  }
}

console.log(`DOC_HASH_SUMMARY checked=${references.size} invalid=${invalid.length}`);
for (const item of invalid) {
  console.error(`DOC_HASH_INVALID hash=${item.hash} locations=${item.locations.join(",")}`);
}

process.exit(invalid.length === 0 ? 0 : 1);
