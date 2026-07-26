# CODEX-04 Checkpoint

Updated: 2026-07-26T05:20:00Z

- Branch: `agent/CODEX-04-auth-tenant-job-concurrency`
- Base: `1eccde0`
- Worktree:
  `D:\productivity\xianyu-worktrees\CODEX-04-auth-tenant-job-concurrency`
- Contract checkpoint: `058a497`.
- Implementation checkpoint: `da2a9b5`.
- Migration `0003_auth_tenant_job_concurrency.sql` preserves legacy textual
  tenant identifiers, backfills missing workspaces and owner memberships, adds
  hashed sessions, tenant foreign keys, composite ownership constraints, and a
  JobRun fencing token.
- API derives a trusted workspace context only after bearer-session and
  membership validation. `x-workspace-id` is only an untrusted selector.
- Job claim is atomic CAS. Renew, checkpoint, completion, failure, and
  cancellation validate workspace, owner, fencing token, live lease, and source
  state. Accepted/rejected transitions are audited.
- Local validation:
  - format, lint, build, typecheck, architecture, compliance, secrets, and
    `git diff --check`: exit 0.
  - `corepack pnpm test`: exit 0; 46 tests.
  - required integration: exit 0; executed 13, skipped 0, passed 13.
  - contract: exit 0; 21 tests.
  - Playwright: exit 0; 4 tests including the real authenticated full stack.
  - empty PostgreSQL: 4 migrations; auth tables, fencing column, and composite
    tenant foreign keys verified.
- The disposable empty database `xianyu_codex04_empty_20260726` was removed
  after successful verification.
- Next: publish the branch only with explicit authorization, observe remote CI,
  and then begin CODEX-05.
