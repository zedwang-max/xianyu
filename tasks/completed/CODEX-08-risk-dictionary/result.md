# CODEX-08 Result

Status: completed, merged, and archived.

Implementation commit:
`028c963248a54f735cb9583c311cd9b5f820b81a`.
Compliance source-link fix:
`48f15b0504ba653d74c160221fdd21e7c81f18db`.

CODEX-08 now gives every newly bootstrapped workspace 19 enabled, source-labelled
built-in rules across restricted categories, advertising superlatives, privacy,
and exaggerated claims. Migration `0005` seeds the same rules for existing
workspaces and prevents exceeding the 500-active-rule bound.

Local scanning converts traditional Chinese to simplified Chinese, emits
separate `HOMOPHONE` findings for probable Chinese phonetic evasions, preserves
source offsets, and applies whole-word boundaries to ASCII rules. Scanned text
remains local and only the existing hash and aggregate counts are stored.

All local gates are green:

- formatting, lint, typecheck, build;
- 64/64 Vitest tests;
- 25/25 required integration tests with zero skips;
- 24/24 contract tests;
- 5/5 Playwright tests, including the real
  API-to-database-to-queue-to-Worker-to-database-to-UI flow;
- architecture, compliance, secrets, governance, and `git diff --check`.

The existing PostgreSQL database and a newly created empty database both
migrated through `0005`. Fresh bootstrap registration created one OWNER
workspace with 19/19 built-in rules enabled.

The first focused integration run failed one assertion because it included a
custom rule when comparing built-in categories; the assertion was narrowed to
built-in rows and the rerun passed 4/4. The first full lint run failed on
`opencc-js` declarations under NodeNext; a narrow typed adapter boundary fixed
the three unsafe-value errors and the full rerun passed. Three bootstrap
diagnostic commands also failed before product writes due to PowerShell
argument quoting or a deliberately invalid test hash; the final valid bootstrap
command passed. Docker version inspection timed out, so Docker Compose is not
claimed as locally verified.

Draft pull request 9 started Actions run `30203951402`. Migration, Ubuntu
static, Windows static, and the required integration suite passed. The
integration job then failed only at `docker compose build`: `api.Dockerfile`
does not copy the newly required `packages/application` package, so the image
build reports `TS2307` for `@xianyu/application`. Playwright was skipped by the
failed dependency.

The minimal fix is two `COPY` lines in `infra/docker/api.Dockerfile`, but
`infra/**` is explicitly forbidden by the current task contract. No out-of-scope
file has been changed. A narrow, independently committed task contract amendment
is required before implementing the fix.

The user approved that narrow scope amendment. Commit
`1605c94eb03dcfbfb86c754c7f3d73a239ca5efd` contains only `task.yaml`. Commit
`7a8bc8fe45a0760eca1408c5e04fa8969c365f13` adds the two required application
package `COPY` lines without changing any other infrastructure file.

The same implementation commit adds 18 virtual-goods review rules, raising the
default dictionary from 19 to 37 rules. Three copyright-circumvention terms use
the verified `prc-copyright-law-article-53` source; all other new terms use the
explicitly non-legal `platform-listing-risk-heuristic` identifier. Migration
`0006` seeds existing workspaces idempotently and enforces remaining active-rule
capacity. New workspace bootstrap continues to use the canonical in-code
dictionary in its registration transaction.

Migration `0006` passed on both `xianyu` and
`xianyu_codex08_fresh_20260726`; the retained empty verification database now
contains 7 migration records and 37 enabled built-in rules. Integration tests
also create isolated databases to prove the existing `0005` to `0006` path and
the new-workspace bootstrap path independently.

Final local validation passed:

- formatting, lint, build, and typecheck;
- 67/67 Vitest tests;
- 27/27 required integration tests with zero skips;
- 24/24 contract tests;
- 5/5 Playwright tests;
- architecture, compliance, secrets, governance, and `git diff --check`.

The first focused integration attempt failed before test execution because a
root test imported the database package's transitive Drizzle migrator. The test
was corrected to execute repository migration SQL in journal order without
expanding dependencies; the focused rerun passed 6/6.

Pull request 9 head `66ba33f91fa859e32bfca8525439e8495dd7d0be`
passed all five jobs in Actions run `30206022476`: migration, Ubuntu static,
Windows static, integration including Docker Compose build, and Playwright.
The pull request was marked ready and merged to main as
`4eac838646ffef7ff849f7dff849d64a51a2c364`.

## Recovery

- Base: `46098d094bdc615d9465f8fe61db3df5302e74c8`
- Contract: `d4e7f35f633f8f8edd1fe679b7aa442295fecde8`
- Implementation: `028c963248a54f735cb9583c311cd9b5f820b81a`
- Source-link fix: `48f15b0504ba653d74c160221fdd21e7c81f18db`
- Finish scope amendment: `1605c94eb03dcfbfb86c754c7f3d73a239ca5efd`
- Finish implementation: `7a8bc8fe45a0760eca1408c5e04fa8969c365f13`
- Pull request: `https://github.com/zedwang-max/xianyu/pull/9`
- Failed Actions run: `30203951402`
- Successful Actions run: `30206022476`
- Merge commit: `4eac838646ffef7ff849f7dff849d64a51a2c364`
- Branch: `agent/CODEX-08-risk-dictionary`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-08-risk-dictionary`

Set `DATABASE_URL` and `REDIS_URL`, run `corepack pnpm db:migrate`, then repeat
the required commands from `task.yaml`. Read `task.yaml`, `state.json`, and the
latest checkpoint before continuing.
