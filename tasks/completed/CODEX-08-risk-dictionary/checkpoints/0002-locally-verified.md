# CODEX-08 Locally Verified Checkpoint

- Base: `46098d094bdc615d9465f8fe61db3df5302e74c8`
- Contract: `d4e7f35f633f8f8edd1fe679b7aa442295fecde8`
- Implementation: `028c963248a54f735cb9583c311cd9b5f820b81a`
- Source-link fix: `48f15b0504ba653d74c160221fdd21e7c81f18db`
- Branch: `agent/CODEX-08-risk-dictionary`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-08-risk-dictionary`

## Verified behavior

- Existing workspaces are seeded by additive migration `0005`; a new bootstrap
  workspace receives the same 19 enabled built-in rules transactionally.
- The dictionary covers four source-labelled categories and built-in rules
  cannot be disabled through the repository.
- Traditional Chinese normalizes to simplified Chinese with source positions
  preserved; probable homophones are labelled `HOMOPHONE`.
- ASCII terms require whole-word boundaries.
- The 500-active-rule limit is workspace isolated and serialized with a
  PostgreSQL advisory transaction lock.
- Raw scanned text is not persisted. Platform capabilities and adapters are
  unchanged.

## Evidence

- Existing database migration through `0005`: exit `0`.
- Empty database migration (`xianyu_codex08_fresh_20260726`): exit `0`; 6
  migration records.
- Empty-database bootstrap: exit `0`; one OWNER workspace and 19/19 enabled
  built-in rules.
- `corepack pnpm format:check`: exit `0`.
- `corepack pnpm lint`: initially exit `1` with three OpenCC declaration
  boundary errors; typed boundary added and rerun exit `0`.
- `corepack pnpm typecheck`: exit `0`.
- `corepack pnpm build`: exit `0`.
- `corepack pnpm test`: exit `0`; 64 executed, 64 passed.
- `corepack pnpm test:integration:required`: exit `0`; 25 executed, 0 skipped,
  25 passed.
- Focused risk integration: initially exit `1` on an over-broad test
  assertion; corrected rerun exit `0`, 4 passed.
- `corepack pnpm test:contract`: exit `0`; 24 passed.
- `corepack pnpm test:e2e`: exit `0`; 5 passed, including two `@real` flows.
- `corepack pnpm architecture:check`: exit `0`.
- `corepack pnpm compliance:check`: exit `0`.
- `corepack pnpm secrets:scan`: exit `0`.
- `corepack pnpm governance:check`: exit `0`; all document hashes and 10 task
  files valid.
- `git diff --check`: exit `0`.
- `docker version` / `docker compose version`: command timed out; Compose is
  unverified locally and no successful claim is made.

## Recovery

Checkout `028c963248a54f735cb9583c311cd9b5f820b81a`, set `DATABASE_URL` and
`REDIS_URL`, run `corepack pnpm db:migrate`, then repeat the required commands
from `task.yaml`. The fresh verification database can be dropped independently;
it contains only synthetic CODEX-08 data.
