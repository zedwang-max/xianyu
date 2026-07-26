import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function isTaskContract(path) {
  return /^tasks\/(?:active|completed)\/[^/]+\/task\.yaml$/.test(path);
}

const trackedContracts = git(["ls-files", "-z", "--", "tasks"])
  .split("\0")
  .filter((path) => isTaskContract(path));

const errors = [];
for (const path of trackedContracts) {
  if (!/^approved-by:\s*\S+/m.test(readFileSync(path, "utf8"))) {
    errors.push(`${path}: missing non-empty approved-by`);
  }
}

function resolveBase() {
  const explicitBase = process.env.TASK_CONTRACT_BASE;
  if (explicitBase) {
    return explicitBase;
  }

  if (process.env.GITHUB_BASE_REF) {
    const remoteBase = `origin/${process.env.GITHUB_BASE_REF}`;
    try {
      git(["rev-parse", "--verify", remoteBase]);
      return remoteBase;
    } catch {
      return process.env.GITHUB_BASE_REF;
    }
  }

  try {
    return git(["merge-base", "HEAD", "origin/main"]);
  } catch {
    return git(["rev-parse", "HEAD^"]);
  }
}

const base = resolveBase();
const commits = git(["rev-list", "--reverse", "--no-merges", `${base}..HEAD`])
  .split(/\r?\n/)
  .filter(Boolean);
let contractCommits = 0;

for (const commit of commits) {
  const rows = git([
    "diff-tree",
    "--no-commit-id",
    "--name-status",
    "-r",
    "-M100%",
    `${commit}^`,
    commit,
  ])
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.split("\t"));

  const contractRows = rows.filter((parts) => parts.slice(1).some((path) => isTaskContract(path)));
  if (contractRows.length === 0) {
    continue;
  }
  contractCommits += 1;

  const archiveOnly = contractRows.every(
    ([status, oldPath, newPath]) =>
      status === "R100" &&
      oldPath.startsWith("tasks/active/") &&
      newPath.startsWith("tasks/completed/") &&
      oldPath.endsWith("/task.yaml") &&
      newPath.endsWith("/task.yaml"),
  );
  if (archiveOnly) {
    continue;
  }

  const changedPaths = new Set(rows.flatMap((parts) => parts.slice(1)));
  const nonContracts = [...changedPaths].filter((path) => !isTaskContract(path));
  if (nonContracts.length > 0) {
    errors.push(`${commit}: task.yaml change is mixed with ${nonContracts.slice(0, 5).join(",")}`);
  }

  for (const [status, ...paths] of contractRows) {
    if (status === "D") {
      errors.push(`${commit}: task.yaml deletion is not an archive rename`);
      continue;
    }
    const currentPath = paths.at(-1);
    const source = git(["show", `${commit}:${currentPath}`]);
    if (!/^approved-by:\s*\S+/m.test(source)) {
      errors.push(`${commit}:${currentPath}: missing non-empty approved-by`);
    }
  }
}

console.log(
  `TASK_CONTRACT_SUMMARY files=${trackedContracts.length} commits=${commits.length} ` +
    `contract_commits=${contractCommits} invalid=${errors.length}`,
);
for (const error of errors) {
  console.error(`TASK_CONTRACT_INVALID ${error}`);
}

process.exit(errors.length === 0 ? 0 : 1);
