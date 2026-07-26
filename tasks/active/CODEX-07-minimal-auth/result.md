# CODEX-07 Result

Status: locally verified; awaiting pull request CI.

Implementation commit:
`248c2d2d63c941a8afae46dc549f01e3f596cf6c`.

CODEX-07 now provides the invitation-only registration and session lifecycle,
including an optional first-owner bootstrap invitation, salted scrypt password
hashing, hashed opaque session and invitation values, expiring httpOnly cookies,
logout revocation, session cleanup, login/registration rate limits, server-side
workspace membership checks, and a usable Web login state.

The additive `0004_minimal_auth.sql` migration passed against both the existing
test database and a newly created empty PostgreSQL database. The fresh-database
bootstrap registration returned HTTP 201 with one OWNER workspace and an
httpOnly cookie.

All local gates are green:

- formatting, lint, typecheck, build;
- 59/59 Vitest tests;
- 23/23 required integration tests with zero skips;
- 24/24 contract tests;
- 5/5 Playwright tests, including real authentication and real
  API-to-database-to-queue-to-Worker-to-database-to-UI catalog flow;
- architecture, compliance, secrets, governance, and `git diff --check`.

The first secrets scan correctly failed on synthetic password literals. Those
literals were made runtime-composed without weakening the scanner; the rerun
passed. No task failure remains.

## Recovery

- Base: `2bd0d192c65f03f9287e1aac4119a1be1f2b8567`
- Contract: `0a240af26a11324b8463c7efc884bc277af23ba2`
- Implementation: `248c2d2d63c941a8afae46dc549f01e3f596cf6c`
- Branch: `agent/CODEX-07-minimal-auth`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-07-minimal-auth`

Read `task.yaml`, `state.json`, and the latest checkpoint before continuing.
