# CODEX-08 Result

Status: locally verified; remote CI failed on a task-scope conflict.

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

## Recovery

- Base: `46098d094bdc615d9465f8fe61db3df5302e74c8`
- Contract: `d4e7f35f633f8f8edd1fe679b7aa442295fecde8`
- Implementation: `028c963248a54f735cb9583c311cd9b5f820b81a`
- Source-link fix: `48f15b0504ba653d74c160221fdd21e7c81f18db`
- Pull request: `https://github.com/zedwang-max/xianyu/pull/9`
- Failed Actions run: `30203951402`
- Branch: `agent/CODEX-08-risk-dictionary`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-08-risk-dictionary`

Set `DATABASE_URL` and `REDIS_URL`, run `corepack pnpm db:migrate`, then repeat
the required commands from `task.yaml`. Read `task.yaml`, `state.json`, and the
latest checkpoint before continuing.
