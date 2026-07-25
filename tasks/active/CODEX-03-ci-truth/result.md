# CODEX-03 Result

Status: local implementation and validation complete; remote CI evidence pending.

## Checkpoint and scope

- Branch: `agent/CODEX-03-ci-truth`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-03-ci-truth`
- Base: `7a34d97a33501b4882e578e5df8127170a2b758a`
- Implementation checkpoint: `a3790e61211486866d24a5005aacc864a8dfc6d1`
- Shared schema and migrations: unchanged.

The only API source change fixes the degraded readiness deadlock required for
Playwright startup. It changes `await reply.code(503)` to `reply.code(503)` and
has a real PostgreSQL/Redis integration regression test.

## CI gates implemented

- `DATABASE_URL` and `REDIS_URL` are the only infrastructure variable names
  used by application, tests, and CI.
- Required integration suites throw when dependencies are absent; they do not
  call `describe.skip`.
- `test-suite-gate.mjs` prints executed/skipped/passed/failed counts and fails
  when executed is zero or skipped is nonzero.
- A fresh PostgreSQL service gets its own migration job and verifies all 3
  migration records.
- The integration job runs real PostgreSQL and Redis commands before container
  configuration/build.
- The Playwright job installs Chromium with corepack pnpm, migrates and builds,
  waits for readiness, runs mock plus real tests, retries in CI, and retains
  trace/screenshot/report artifacts on failure.
- Existing 3 mock UI tests remain. The real test uploads through the browser,
  observes API acceptance, waits for BullMQ Worker completion, verifies the
  PostgreSQL JobRun, and checks the final UI counts.

## Actual validation

| Command or gate                           | Exit | Result                                   |
| ----------------------------------------- | ---: | ---------------------------------------- |
| required integration without DB/Redis     |    1 | 4 required suites failed; no silent skip |
| `corepack pnpm test:integration:required` |    0 | executed 8, skipped 0, passed 8          |
| `corepack pnpm test:contract`             |    0 | 21 tests                                 |
| `corepack pnpm test`                      |    0 | 41 tests, 13 files                       |
| `corepack pnpm test:e2e:mock`             |    0 | 3 mock tests                             |
| `corepack pnpm test:e2e:real`             |    0 | 1 real full-stack test                   |
| `corepack pnpm test:e2e`                  |    0 | all 4; services auto-started and cleaned |
| `corepack pnpm format:check`              |    0 | passed                                   |
| `corepack pnpm lint`                      |    0 | passed                                   |
| `corepack pnpm build`                     |    0 | passed                                   |
| `corepack pnpm typecheck` after build     |    0 | passed                                   |
| architecture, compliance, secrets         |    0 | passed                                   |
| `git diff --check`                        |    0 | passed                                   |

The disposable database `xianyu_codex03_ci` was empty before applying the same
3 migrations. Memurai at `127.0.0.1:6379` supplied the real Redis dependency.

## Failures retained

- Fresh-worktree typecheck initially returned exit 2 with TS6305 because
  composite declarations had not been built. CI now builds before typecheck.
- The first suite-gate implementation returned exit 1 on Windows because
  `spawnSync corepack.cmd` produced `EINVAL`. It now invokes Vitest through the
  current Node executable and emits the JSON summary on Windows and Linux.
- The first Playwright-managed startup did not execute tests. A degraded API
  readiness request hung because Fastify Reply was awaited. The API fix and a
  finite-503 integration test resolved it; the clean auto-start rerun passed all
  4 tests.
- Intermediate lint findings in new tests were fixed; final lint is clean.

## External blocker and recovery

`git remote -v` returns no configured remote. No branch was pushed and no PR was
created. Therefore GitHub Actions has not run, and this result does not claim
remote PostgreSQL/Redis or Playwright log evidence.

To finish CODEX-03:

1. Configure the intended Git remote.
2. Obtain explicit push authorization.
3. Push `agent/CODEX-03-ci-truth` and observe static, migration, integration,
   and Playwright jobs.
4. Confirm the integration log contains `executed=8 skipped=0` and Playwright
   reports 4 passed tests.
5. Record run URLs, exit states, and any artifacts in this result, then mark the
   task complete.

CODEX-04 must not start until that dependency evidence is recorded.
