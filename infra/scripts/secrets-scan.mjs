import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const ignoredDirectories = new Set([
  ".git",
  "node_modules",
  "dist",
  "coverage",
  "playwright-report",
  "test-results",
]);
const ignoredFiles = new Set(["pnpm-lock.yaml", ".env.example", "secrets-scan.mjs"]);
const textExtensions = new Set([
  ".css",
  ".html",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".sql",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);
const patterns = [
  /sk-[A-Za-z0-9_-]{20,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /(?:password|api[_-]?key|secret|token)\s*[:=]\s*["'][^"']{8,}["']/gi,
  /COOKIES?_STR/gi,
];

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map(async (entry) => {
        if (entry.isDirectory() && ignoredDirectories.has(entry.name)) return [];
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return collect(fullPath);
        if (ignoredFiles.has(entry.name)) return [];
        return textExtensions.has(path.extname(entry.name).toLowerCase()) ? [fullPath] : [];
      }),
    )
  ).flat();
}

const violations = [];
for (const file of await collect(root)) {
  const source = await readFile(file, "utf8");
  for (const pattern of patterns) {
    if (pattern.test(source)) {
      violations.push(`${path.relative(root, file)}: matched ${pattern}`);
    }
    pattern.lastIndex = 0;
  }
}

if (violations.length) {
  console.error(violations.join("\n"));
  process.exit(1);
}
console.log("No secrets or cookie configuration detected");
