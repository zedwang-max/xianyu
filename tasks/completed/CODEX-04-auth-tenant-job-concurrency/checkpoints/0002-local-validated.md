# 0002 Local Validated

- Implementation commit: `da2a9b5`.
- Authentication uses SHA-256 session token hashes and active workspace
  memberships; request headers do not directly establish tenant identity.
- Tenant-owned JobRun, checkpoint, import, product, variant, rule, and scan
  records now have enforced workspace relationships.
- Atomic claim increments fencing token; stale owners and tokens cannot renew,
  checkpoint, finish, fail, or overwrite cancellation.
- Real PostgreSQL concurrency and authorization tests: 5 passed.
- Full local gates: 46 Vitest, 13 required integration, 21 contract, and 4
  Playwright tests passed.
- Fresh database applied 4 migrations and exposed all expected constraints.
- Resume: push `agent/CODEX-04-auth-tenant-job-concurrency` only after explicit
  authorization, open a PR without merging, and record GitHub Actions evidence.
