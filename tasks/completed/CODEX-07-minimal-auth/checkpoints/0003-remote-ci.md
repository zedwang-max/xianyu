# CODEX-07 Remote CI Checkpoint

- Pull request: `https://github.com/zedwang-max/xianyu/pull/8`
- Verified head: `11fa38c8177d6737dd9daaaa602a515a08a70c0b`
- GitHub Actions run: `30202758983`

## Failure and repair

The first pull request run `30200007930` failed only in the empty-database
migration job. Migration itself succeeded, but the workflow still asserted that
the Drizzle migration table contained exactly four rows. Migration `0004`
correctly made the actual count five, so integration and Playwright were
blocked by the dependency graph.

The user explicitly approved expanding CODEX-07 to the CI workflow. The scope
amendment is isolated in
`b52b030a0b2854368874c88a6bd2709af6477c47`. Commit
`11fa38c8177d6737dd9daaaa602a515a08a70c0b` now derives the expected count
from `packages/db/migrations/meta/_journal.json` and compares it with the
database, eliminating the stale hard-coded count.

## Verified run

Run `30202758983` passed all five required jobs:

- migration: pass;
- integration and Docker Compose build: pass;
- Playwright mock and real browser gates: pass;
- static Ubuntu: pass;
- static Windows: pass.

The evidence checkpoint commit must receive the same required checks before the
pull request is merged.
