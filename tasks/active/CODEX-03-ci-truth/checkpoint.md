# CODEX-03 Checkpoint

Updated: 2026-07-25T16:53:00Z

- Branch: `agent/CODEX-03-ci-truth`
- Base: `7a34d97a33501b4882e578e5df8127170a2b758a`
- Runtime dependency: `42cbe6c6dba7a87a22ee864c78ac24b47c724047`
- Implementation checkpoint: `a3790e61211486866d24a5005aacc864a8dfc6d1`.
- Scope amendment: `apps/api/src/app.ts` is allowed only for the discovered
  degraded-readiness deadlock (`await reply.code(503)`); no business route or
  schema change is authorized.
- `tests/contract/ci-truth.test.ts` is allowed to prevent CI gate regression.
- Validation:
  - Missing DB/Redis: `corepack pnpm test:integration:required` exit 1;
    4 required suites failed during collection instead of skipping.
  - PostgreSQL/Redis present: exit 0; executed 8, skipped 0, passed 8.
  - `corepack pnpm test`: exit 0; 41 tests in 13 files.
  - `corepack pnpm test:contract`: exit 0; 21 tests.
  - `corepack pnpm test:e2e:mock`: exit 0; 3 tests.
  - `corepack pnpm test:e2e:real`: exit 0; 1 test.
  - `corepack pnpm test:e2e`: exit 0; all 4 tests with Playwright-managed
    production API, Worker, and Web processes.
  - format, lint, build, typecheck, architecture, compliance, secrets, and
    `git diff --check`: exit 0.
- Readiness blocker found and fixed: degraded `/health/ready` now returns a
  finite 503 instead of awaiting a Fastify Reply before its body is sent.
- CI defines static Windows/Linux, empty migration, required integration, and
  Playwright jobs. Playwright uses corepack pnpm, readiness, retries, trace,
  screenshots, timeout, and artifact upload.
- Blocker: no Git remote is configured and push is not authorized. Remote CI
  logs have not been produced; CODEX-03 remains awaiting remote CI evidence.
