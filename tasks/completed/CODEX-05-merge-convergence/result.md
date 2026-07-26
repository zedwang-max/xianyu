# CODEX-05 Result

Status: complete; pull request 4 was merged and the resulting `main` commit
passed every remote gate.

## Delivered

- Merged CODEX-02, CODEX-03, and CODEX-04 in dependency order after their actual
  CI gates passed.
- Corrected the fake XY-001 long hash to a resolvable commit.
- Added `tasks/completed/` policy and moved six evidence-complete task records.
- Required non-empty `approved-by` and isolated task.yaml content commits.
- Added CI validation for commit-like documentation hashes through
  `git cat-file -e`.
- Ignored `.playwright-cli/` and removed three obsolete XY worktrees after
  confirming patch equivalence and synthetic-only generated artifacts.
- Retained all three XY branches as recovery points.

## Local validation

| Gate                                      | Exit | Result                                  |
| ----------------------------------------- | ---: | --------------------------------------- |
| `corepack pnpm format:check`              |    0 | passed                                  |
| `corepack pnpm lint`                      |    0 | passed                                  |
| `corepack pnpm build`                     |    0 | API, Web, Worker and packages built     |
| `corepack pnpm typecheck`                 |    0 | passed                                  |
| `corepack pnpm db:migrate`                |    0 | four migrations present                 |
| `corepack pnpm test:integration:required` |    0 | executed 13, skipped 0, passed 13       |
| `corepack pnpm test`                      |    0 | 49 tests, 15 files                      |
| `corepack pnpm test:e2e`                  |    0 | 4 tests including the real catalog flow |
| `corepack pnpm test:contract`             |    0 | 24 tests                                |
| architecture, compliance, secrets         |    0 | passed                                  |
| `corepack pnpm governance:check`          |    0 | 12 hashes, 7 contracts, zero invalid    |
| `git diff --check`                        |    0 | passed                                  |

The first unconfigured `pnpm test` attempt failed as designed because
`DATABASE_URL` and `REDIS_URL` were absent; five integration suites executed
zero tests rather than silently skipping. The configured rerun used the local
synthetic PostgreSQL/Memurai instances and passed. Both instances were stopped
after validation.

## Remote validation

GitHub Actions run `30194116104` initially rejected four documented XY hashes
because their recovery branches existed only locally. The migration,
integration/Compose build, and Playwright jobs passed. After publishing the
three retained XY branches, the failed static jobs were rerun and all five jobs
were successful:

- empty-database migration: success;
- required integration and Compose build: success;
- mock and real Playwright: 4 passed;
- Ubuntu static including governance: success;
- Windows static including governance: success.

No platform capability, schema, application behavior, or production data was
changed by the recovery-branch publication.

The evidence-only head `fdbf33440c10b38165f833d2960470448ffeb9d4`
passed all five jobs in run `30194389742`. Pull request 4 was then merged as
`87d7a5bf1a7143e05e18b07f9deb0f8ee79a8799`. The resulting `main` push run
`30194549812` also passed all five jobs, including empty-database migration,
required integration, Compose build, and four Playwright tests.

## Recovery

- Integrated base: `e429a2821e8f0c40d0420d38bf668ee6d81a2c98`
- Governance implementation: `e11e9dc`
- Completed-record archive: `4143dcf`
- Final evidence head: `fdbf33440c10b38165f833d2960470448ffeb9d4`
- Main merge: `87d7a5bf1a7143e05e18b07f9deb0f8ee79a8799`
- XY recovery branches remain under `agent/XY-*`.
