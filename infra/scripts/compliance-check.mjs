import { readFile } from "node:fs/promises";

const required = [
  "docs/compliance/source-register.md",
  "docs/compliance/capability-matrix.md",
  "docs/compliance/prohibited-automation.md",
];
for (const file of required) await readFile(file, "utf8");
const env = await readFile(".env.example", "utf8");
if (!env.includes("PLATFORM_WRITES_ENABLED=false"))
  throw new Error("Platform writes must default to false");
const modes = await readFile("packages/domain/src/actions/capabilities.ts", "utf8");
if (modes.includes("WRITE_AUTO")) throw new Error("WRITE_AUTO is prohibited");
console.log("Compliance guardrails are present");
