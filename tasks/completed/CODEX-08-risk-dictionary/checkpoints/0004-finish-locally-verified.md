# CODEX-08 Finish Locally Verified

- Base: `46098d094bdc615d9465f8fe61db3df5302e74c8`
- Original contract: `d4e7f35f633f8f8edd1fe679b7aa442295fecde8`
- Finish scope amendment:
  `1605c94eb03dcfbfb86c754c7f3d73a239ca5efd`
- Original implementation: `028c963248a54f735cb9583c311cd9b5f820b81a`
- Finish implementation: `7a8bc8fe45a0760eca1408c5e04fa8969c365f13`
- Pull request: `https://github.com/zedwang-max/xianyu/pull/9`

## Verified behavior

- `infra/docker/api.Dockerfile` now copies the application workspace manifest
  before install and the application source before build.
- The canonical dictionary contains 37 rules. The 18 additions cover virtual
  goods infringement wording, unsupported authorization claims, and exaggerated
  knowledge-product outcomes.
- Legal source IDs are limited to verified copyright-law article 53 cases.
  Other additions use `platform-listing-risk-heuristic`, explicitly documented
  as an experience-based human-review signal rather than a legal conclusion.
- Additive migration `0006` computes actual pending capacity, seeds existing
  workspaces, and is idempotent when replayed.
- A new workspace receives the same 37 rules inside bootstrap registration.
- Platform adapters and capabilities remain unchanged and DENIED.

## Evidence

- Development database migration through `0006`: exit `0`.
- Retained empty verification database migration through `0006`: exit `0`; 7
  migration records and 37 enabled built-in rules.
- Focused risk integration: first exit `1` because the root test imported a
  transitive Drizzle migrator; corrected rerun exit `0`, 6 passed.
- `corepack pnpm format:check`: exit `0`.
- `corepack pnpm lint`: exit `0`.
- `corepack pnpm build`: exit `0`.
- `corepack pnpm typecheck`: exit `0`.
- `corepack pnpm test`: exit `0`; 67 executed, 67 passed.
- `corepack pnpm test:integration:required`: exit `0`; 27 executed, 0 skipped,
  27 passed.
- `corepack pnpm test:e2e`: exit `0`; 5 passed.
- `corepack pnpm test:contract`: exit `0`; 24 passed.
- `corepack pnpm architecture:check`: exit `0`.
- `corepack pnpm compliance:check`: exit `0`.
- `corepack pnpm secrets:scan`: exit `0`.
- `corepack pnpm governance:check`: exit `0`; all document hashes and 10 task
  files valid.
- `git diff --check`: exit `0`.

## Recovery

Checkout `7a8bc8fe45a0760eca1408c5e04fa8969c365f13`, set `DATABASE_URL` and
`REDIS_URL`, run `corepack pnpm db:migrate`, and repeat the required commands
from `task.yaml`. Push the branch and inspect all five jobs on pull request 9
before merge.
