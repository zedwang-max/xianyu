# CODEX-04 Result

Status: local implementation complete; remote publication and CI evidence pending.

## Checkpoints

- Contract: `058a497`
- Implementation: `da2a9b5`

## Delivered

- Server-authenticated bearer sessions stored only as SHA-256 hashes.
- Membership-authorized trusted workspace context; forged selectors return
  403, and cross-workspace resource lookup returns 404.
- Data-preserving workspace ID alignment and tenant foreign keys.
- Composite workspace relationships for variants, imports, and checkpoints.
- Atomic JobRun claim with monotonic fencing token.
- Owner/token/live-lease/source-state checks for renew, checkpoint, terminal,
  and cancellation transitions.
- Audits for accepted transitions and stale/illegal rejections.
- Web requests attach a locally supplied session token; no account UI or
  production identity provider was added.

## Actual validation

| Command or gate                           | Exit | Result                               |
| ----------------------------------------- | ---: | ------------------------------------ |
| `corepack pnpm format:check`              |    0 | passed                               |
| `corepack pnpm lint`                      |    0 | passed                               |
| `corepack pnpm build`                     |    0 | passed                               |
| `corepack pnpm typecheck`                 |    0 | passed                               |
| `corepack pnpm test`                      |    0 | 46 tests, 14 files                   |
| `corepack pnpm test:integration:required` |    0 | executed 13, skipped 0, passed 13    |
| `corepack pnpm test:contract`             |    0 | 21 tests                             |
| `corepack pnpm test:e2e`                  |    0 | 4 tests, real authenticated flow     |
| architecture, compliance, secrets         |    0 | passed                               |
| fresh PostgreSQL migration                |    0 | 4 migrations and constraints present |
| `git diff --check`                        |    0 | passed                               |

The local PostgreSQL migration also succeeded against the existing development
database. A separate empty database was migrated, queried, and then removed.

## Remote closure

- Pull request: `3`
- CI run: `30193601138`
- Gates: four-migration empty database, required integration with zero skips,
  authenticated Playwright flow, Ubuntu static, and Windows static all succeeded.
- Main merge: `e429a2821e8f0c40d0420d38bf668ee6d81a2c98`

CODEX-05 was created from this main commit. No later task may use the former
mixed XY service environment.
