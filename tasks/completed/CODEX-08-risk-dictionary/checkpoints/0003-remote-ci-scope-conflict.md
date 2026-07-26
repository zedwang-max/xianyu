# CODEX-08 Remote CI Scope Conflict

- Pull request: `https://github.com/zedwang-max/xianyu/pull/9`
- Actions run: `30203951402`
- Branch head submitted to CI:
  `3e47a1b50ab4b828d025e54ebd1dba9fa0060723`

## Actual result

- Migration: passed.
- Static Ubuntu: passed.
- Static Windows: passed.
- Required integration tests: passed.
- Docker Compose config: passed.
- Docker Compose build: failed.
- Playwright: skipped because it depends on the integration job.

The failed image build reports:

`apps/api/src/app.ts(5,69): error TS2307: Cannot find module
'@xianyu/application' or its corresponding type declarations.`

The API Dockerfile copies each API workspace dependency explicitly, but it does
not copy `packages/application/package.json` before install or
`packages/application` before build.

## Scope decision

The minimal fix is to add those two `COPY` lines to
`infra/docker/api.Dockerfile`. The current task contract forbids `infra/**`, so
no fix has been applied. Resume only after an approved, independently committed
task contract amendment adds that single Dockerfile to `allowed_paths` and
narrows the corresponding forbidden path.
