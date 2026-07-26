# CODEX-09 Locally Verified

- Base: `f9613e037782e27501a0d0dc99453170394ebde2`.
- Contract: `e73c0e7d7ca946a4680e1f5dffe556c6cbc9a038`.
- Implementation: `8e52ee58f20e391853eff7b2cc2733b95112ff51`.
- Branch: `agent/CODEX-09-mobile-pwa`.
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-09-mobile-pwa`.

## Verified behavior

- The Web build contains a standalone manifest, 192px and 512px maskable PNG icons, a Service Worker, and an explicit offline banner.
- Tailscale `.ts.net` hosts and explicitly empty `VITE_API_BASE_URL` use relative `/api` and `/health` requests. Vite allows only the `.ts.net` suffix in addition to its localhost defaults.
- The Service Worker does not intercept or cache API, health, or other non-GET requests. Static shell caching provides an offline page without storing authenticated API bodies.
- A Web Share Target POST stores only a temporary local draft. The authenticated user must explicitly choose `buyer_message` or `sourcing_lead` before the API creates an inbox record.
- Workspace plus share idempotency key prevents duplicate records. React renders shared text as text and the browser test proves an HTML event payload is not executed.
- Optional VAPID configuration is all-or-none. Push subscriptions are membership-bound, endpoints require HTTPS, notification targets require same-origin relative paths, and delivery failures do not log endpoints or keys.
- The authenticated push trigger was tested with an injected transport. Real Android delivery remains an operator acceptance step.
- At 360px the tested page has equal viewport and document widths.
- Migration `0007` succeeded on the development database and on a disposable empty database. The empty database reported 8 migration rows and both mobile tables, then was deleted.
- The existing main development service was restored after browser testing; local readiness returned PostgreSQL, Redis, and Worker as `ok`.

## Final local evidence

- `corepack pnpm format:check`: exit `0`.
- `corepack pnpm lint`: exit `0`.
- `corepack pnpm build`: exit `0`.
- `corepack pnpm typecheck`: exit `0`.
- `corepack pnpm test`: exit `0`; 71 passed.
- `corepack pnpm test:integration:required`: exit `0`; 31 executed, 0 skipped, 31 passed.
- `corepack pnpm test:e2e`: exit `0`; 8 passed.
- `corepack pnpm test:contract`: exit `0`; 24 passed.
- `corepack pnpm architecture:check`: exit `0`.
- `corepack pnpm compliance:check`: exit `0`.
- `corepack pnpm secrets:scan`: exit `0`.
- `corepack pnpm governance:check`: exit `0`; 39 document hashes and 11 task contracts valid.
- `git diff --check`: exit `0`.

## Failed attempts retained

- The first full Vitest run against shared Redis `6379` exited `1` after all 70 assertions passed because the already-running main Worker held a fault-injection job during suite cleanup. A temporary Memurai instance on `6389` isolated the suite; final runs passed.
- The first full Playwright attempt exited `1` before executing tests because a stale `development` Worker heartbeat made readiness appear occupied. A unique build identity isolated subsequent runs.
- Two subsequent Playwright runs executed 8 tests but exited `1` with 6 passed and 2 existing mock tests failed. The Service Worker was routing protected requests through its own `fetch`, bypassing Playwright page routes. Leaving protected requests entirely unmanaged by the Service Worker fixed the cache boundary and the final 8/8 run passed.
- Two disposable-database helper commands exited `1` due to PowerShell quoting and `tsx -e` top-level-await syntax before their intended verification query. No database was created by the first two commands; a later isolated run migrated, verified, and deleted the disposable database successfully.

## Recovery

Checkout `8e52ee58f20e391853eff7b2cc2733b95112ff51`, set `DATABASE_URL` and an isolated `REDIS_URL`, run `corepack pnpm db:migrate`, then repeat all required commands in `task.yaml`. Do not claim Android installation, share-sheet integration, or real push delivery until the operator completes the phone checklist in `docs/runbooks/mobile-access.md`.
