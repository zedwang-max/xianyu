# CODEX-04 Checkpoint

Updated: 2026-07-26T05:05:16Z

- Branch: `agent/CODEX-04-auth-tenant-job-concurrency`
- Base: `1eccde0`
- Worktree:
  `D:\productivity\xianyu-worktrees\CODEX-04-auth-tenant-job-concurrency`
- Contract defined; no business implementation or migration has been written.
- Existing risk identified: `workspaces.id` is UUID while tenant-owned tables
  currently store textual workspace IDs. The migration must preserve existing
  rows and cannot add invalid foreign keys blindly.
- Existing concurrency risk identified: lease acquisition and terminal updates
  are unconditional; no fencing token exists.
- Next verification node: add schema/migration design plus failing real
  PostgreSQL tests for membership denial, double claim, takeover, stale finish,
  and cancel/finish races.
