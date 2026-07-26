# CODEX-09 CI Playwright Fix

- Pull request: [#10](https://github.com/zedwang-max/xianyu/pull/10).
- Failed Actions run: `30210607182`.
- Failed job: `playwright`, job id `89816358289`.
- Fix commit: `082fec4d105fa0b4ff5284f11996e16cf29d7201`.

## Evidence

- Migration, Ubuntu static, Windows static, and required integration jobs passed.
- Playwright executed all 8 tests: 7 passed and the 360px mobile share flow failed after retries.
- The failing assertion reported `{ viewport: 360, content: 373 }` at `tests/e2e/mobile-pwa.spec.ts:128`.
- Share persistence, explicit kind selection, and HTML escaping completed before the width assertion.

## Focused fix

At the 420px breakpoint, the application shell now permits inherited emergency wrapping, all shell descendants can shrink below intrinsic min-content width, and inbox metadata can wrap. No business logic, platform boundary, schema, queue, authentication, or Service Worker cache behavior changed.

## Verification

- `corepack pnpm --filter @xianyu/web build`: exit `0`.
- `corepack pnpm exec playwright test tests/e2e/mobile-pwa.spec.ts`: exit `0`; 3 passed.
- `corepack pnpm format:check`: exit `0`.
- `git diff --check`: exit `0`.
- The pre-existing main API, Web, and Worker processes were restored; `/health/ready` reported PostgreSQL, Redis, and Worker as `ok`.

## Recovery

Checkout `082fec4d105fa0b4ff5284f11996e16cf29d7201`, build the Web package, start API, Worker, and Vite preview from that commit, then run the focused Playwright command with `DATABASE_URL`, `REDIS_URL`, and `PLAYWRIGHT_REUSE_EXISTING_SERVER=true`.
