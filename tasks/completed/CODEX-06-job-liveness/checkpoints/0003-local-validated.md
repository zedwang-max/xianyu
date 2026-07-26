# CODEX-06 Local Validation Checkpoint

- Implementation:
  `3a68806c5b022087c9a5df9d4936b06fe78c03fe`
- Real process-kill test:
  `26c98a4145f3e3a24125618f43f32ceeba22d009`
- Final lint fix:
  `a9408260f47ca4018cbbaece3d09e390f6a0ea88`

## Passed commands

- `corepack pnpm format:check`: exit 0
- `corepack pnpm lint`: exit 0
- `corepack pnpm build`: exit 0
- `corepack pnpm typecheck`: exit 0
- `corepack pnpm test`: exit 0, 55 passed in 16 files
- `corepack pnpm test:integration:required`: exit 0, 19 executed, 0 skipped,
  19 passed
- `corepack pnpm test:contract`: exit 0, 24 passed
- `corepack pnpm architecture:check`: exit 0
- `corepack pnpm compliance:check`: exit 0
- `corepack pnpm secrets:scan`: exit 0
- `corepack pnpm governance:check`: exit 0
- `git diff --check`: exit 0

The liveness suite used local synthetic PostgreSQL and Memurai. Its kill path
started a real child process, bound the lease owner to that PID, killed the
process, expired the orphaned lease, requeued a stable recovery job, incremented
the fencing token, and completed with the replacement owner.

The synthetic services were stopped after validation and their ports were
released.

Next: push `agent/CODEX-06-job-liveness`, open a pull request to `main`, and
require every remote CI job before merge.
