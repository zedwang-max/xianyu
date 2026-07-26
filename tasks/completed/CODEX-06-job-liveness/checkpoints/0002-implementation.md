# CODEX-06 Implementation Checkpoint

- Implementation:
  `3a68806c5b022087c9a5df9d4936b06fe78c03fe`
- Added stable queue options with retry backoff greater than the database lease.
- Nonterminal claim misses now throw a retryable error; terminal redelivery is
  idempotent.
- Expired `CANCELLATION_REQUESTED` jobs preserve that status when claimed and
  finish directly as `CANCELLED`.
- Rejected finish/checkpoint writes reread the database and route cancellation
  or terminal outcomes without accepting a stale owner.
- The Worker periodically adds stable recovery jobs for expired RUNNING and
  cancellation-requested leases.
- PENDING catalog cancellation updates JobRun and ImportBatch in one
  transaction.

## Validation

- New liveness integration suite: exit 0, 6 passed.
- Affected integration selection: exit 0, 13 passed.
- Unit: exit 0, 12 passed.
- Contract: exit 0, 24 passed.
- Build, typecheck, lint, format, architecture, compliance, secrets, and
  governance: exit 0.

## Expected failures observed

- The pre-implementation liveness suite exited 1 because
  `apps/worker/src/job-liveness.ts` did not exist; this was the intended red
  test.
- The first root typecheck exited 1 because fresh worktree project-reference
  outputs had not been built. `corepack pnpm build` completed successfully, and
  the subsequent root typecheck exited 0.

Next: run the complete required integration suite and a process-level Worker
kill/recovery smoke test against the local synthetic PostgreSQL and Memurai
runtimes.
