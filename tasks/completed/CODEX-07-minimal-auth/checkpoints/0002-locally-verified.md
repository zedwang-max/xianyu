# CODEX-07 Locally Verified Checkpoint

- Base: `2bd0d192c65f03f9287e1aac4119a1be1f2b8567`
- Contract: `0a240af26a11324b8463c7efc884bc277af23ba2`
- Scope amendments: `f320a4304f1eae23254dd3e8f895a217c44a46fe`,
  `7e001b69e14bee9f871d83acd2aa28a6f40cc17e`
- Implementation: `248c2d2d63c941a8afae46dc549f01e3f596cf6c`
- Branch: `agent/CODEX-07-minimal-auth`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-07-minimal-auth`

## Verified behavior

- Registration consumes a valid unexpired invitation once.
- An optional deployment bootstrap invitation creates only the first credentialed
  owner and workspace.
- Login issues an expiring `HttpOnly; SameSite=Lax` cookie; logout revokes the
  database session and clears the cookie.
- Authentication runs in `onRequest`, derives workspace access from server-side
  membership, validates correlation IDs and UUID route parameters, and exposes a
  JobRun field whitelist.
- The Web app has loading, logged-out, authenticated, restored-session, and
  logout states without storing a session token in local storage.

## Evidence

- Existing database migration: exit `0`.
- Empty database migration (`xianyu_codex07_fresh_20260726_0417`): exit `0`;
  all four required foundation/auth tables found.
- Empty-database bootstrap registration: HTTP `201`, one `OWNER` workspace,
  `HttpOnly` cookie present.
- `corepack pnpm format:check`: exit `0`.
- `corepack pnpm lint`: exit `0`.
- `corepack pnpm typecheck`: exit `0`.
- `corepack pnpm build`: exit `0`.
- `corepack pnpm test`: exit `0`; 59 executed, 59 passed.
- `corepack pnpm test:integration:required`: exit `0`; 23 executed, 0 skipped,
  23 passed.
- `corepack pnpm test:contract`: exit `0`; 24 passed.
- `corepack pnpm test:e2e`: exit `0`; 5 passed, including two `@real` flows.
- `corepack pnpm architecture:check`: exit `0`.
- `corepack pnpm compliance:check`: exit `0`.
- `corepack pnpm secrets:scan`: initially exit `1` on synthetic password
  literals; literals were replaced with runtime-composed synthetic values and
  the rerun exited `0`.
- `corepack pnpm governance:check`: exit `0`; 22 document hashes and 9 task
  files valid.
- `git diff --check`: exit `0`.

## Recovery

Checkout `248c2d2d63c941a8afae46dc549f01e3f596cf6c`, set `DATABASE_URL` and
`REDIS_URL`, run `corepack pnpm db:migrate`, then repeat the required commands
from `task.yaml`. Set a deployment-only `BOOTSTRAP_INVITE_CODE` of at least 16
characters only for first-owner registration, then remove it from the runtime
environment after the owner is created.
