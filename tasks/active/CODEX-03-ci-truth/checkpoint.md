# CODEX-03 Checkpoint

Updated: 2026-07-25T16:34:00Z

- Branch: `agent/CODEX-03-ci-truth`
- Base: `7a34d97a33501b4882e578e5df8127170a2b758a`
- Runtime dependency: `42cbe6c6dba7a87a22ee864c78ac24b47c724047`
- Current phase: contract defined.
- Scope amendment: `apps/api/src/app.ts` is allowed only for the discovered
  degraded-readiness deadlock (`await reply.code(503)`); no business route or
  schema change is authorized.
- `tests/contract/ci-truth.test.ts` is allowed to prevent CI gate regression.
- Next: inspect only CI, integration test gates, and Playwright configuration.
