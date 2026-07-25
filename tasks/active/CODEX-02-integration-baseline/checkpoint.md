# CODEX-02 Checkpoint

Updated: 2026-07-25T16:31:00Z

- Branch: `agent/CODEX-02-integration-baseline`
- Base: `3783a39c443378ed2f5fa2169040593144f8adee`
- Integration order: XY-001 `e477bc9`, XY-002 `a181518`, XY-003 `a249a0d`,
  evidence `2a31fb3`.
- Contract commit: `f90bb51`
- XY-001 source: `e477bc9`; integrated commit: `c93adff`; conflicts: none.
- XY-001 validation:
  - `corepack pnpm test:unit`: exit 0, 8 tests.
  - `corepack pnpm test:integration`: exit 0, 3 tests with PostgreSQL enabled.
  - `corepack pnpm build`: exit 0.
  - `corepack pnpm typecheck`: exit 0.
- XY-002 source: `a181518`; integrated commit: `fdbdf0d`; conflicts: none.
- XY-002 validation:
  - `corepack pnpm test:contract`: exit 0, 14 tests.
  - `corepack pnpm build`: exit 0.
  - `corepack pnpm typecheck`: exit 0.
  - `docker compose config` with the installed Docker CLI: exit 0.
  - Production API package started with plain Node: exit 0 for readiness;
    PostgreSQL, Redis, and Worker all reported ready.
  - Production Worker package started with plain Node: heartbeat
    `zedwang-8204` was observed in PostgreSQL.
  - API and Worker smoke processes were stopped with `SIGINT`; the Windows
    wrapper returned exit 1 after the expected interactive batch termination.
- Docker daemon validation remains blocked because WSL 2 is not enabled.
- The prior mixed development environment (XY-003 API/Web plus XY-001 Worker)
  was stopped before the XY-003 gate.
- XY-003 value source: `a249a0d`; integrated commit: `298caf4`; conflicts:
  none.
- XY-003 evidence source: `2a31fb3`; integrated commit: `e289276`;
  conflicts: none.
- XY-003 validation:
  - `corepack pnpm test:unit`: exit 0, 12 tests.
  - `corepack pnpm test:integration`: exit 0, 5 tests with PostgreSQL enabled.
  - `corepack pnpm build`: exit 0.
  - `corepack pnpm typecheck`: exit 0.
  - `corepack pnpm test:e2e`: exit 0, 3 Playwright tests; API and Web were
    started from this integration worktree.
- Next: expose one build identity across API, Web, Worker, and container builds.
