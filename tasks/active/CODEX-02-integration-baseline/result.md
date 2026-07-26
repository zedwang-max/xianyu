# CODEX-02 Result

Status: completed with Docker runtime explicitly unverified.

## Recoverable baseline

- Branch: `agent/CODEX-02-integration-baseline`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-02-integration-baseline`
- Runtime checkpoint: `42cbe6c6dba7a87a22ee864c78ac24b47c724047`
- Base: `3783a39c443378ed2f5fa2169040593144f8adee`
- XY-001 `e477bc9` -> `c93adff`; conflicts: none.
- XY-002 `a181518` -> `fdbdf0d`; conflicts: none.
- XY-003 value `a249a0d` -> `298caf4`; conflicts: none.
- XY-003 evidence `2a31fb3` -> `e289276`; conflicts: none.

The temporary status-label CSS edit was outside `allowed_paths`; it was removed
before the final checkpoint by `42cbe6c`. The final tree has no out-of-scope
content change.

## Actual commands

| Command or gate                                      |    Exit | Result                                   |
| ---------------------------------------------------- | ------: | ---------------------------------------- |
| XY-001 `corepack pnpm test:unit`                     |       0 | 8 tests                                  |
| XY-001 `corepack pnpm test:integration`              |       0 | 3 PostgreSQL tests                       |
| XY-002 `corepack pnpm test:contract`                 |       0 | 14 tests                                 |
| XY-003 `corepack pnpm test:unit`                     |       0 | 12 tests                                 |
| XY-003 `corepack pnpm test:integration`              |       0 | 5 PostgreSQL tests                       |
| `corepack pnpm format:check`                         |       0 | LF baseline enforced by `.gitattributes` |
| `corepack pnpm lint`                                 |       0 | no findings                              |
| `corepack pnpm typecheck`                            |       0 | all workspaces                           |
| `corepack pnpm test:contract`                        |       0 | 18 tests                                 |
| `corepack pnpm test` with integration database       |       0 | 35 tests, 10 files                       |
| `corepack pnpm build` with checkpoint build identity |       0 | API, Web, Worker                         |
| `corepack pnpm test:e2e`                             |       0 | 3 Playwright tests                       |
| `corepack pnpm db:migrate` on an empty database      |       0 | 3 migrations, 12 tables                  |
| `corepack pnpm db:check`                             |       0 | healthy                                  |
| `corepack pnpm architecture:check`                   |       0 | passed                                   |
| `corepack pnpm compliance:check`                     |       0 | passed                                   |
| `corepack pnpm secrets:scan`                         |       0 | passed                                   |
| `docker compose config --quiet`                      |       0 | valid with `BUILD_COMMIT`                |
| `git diff --check`                                   |       0 | clean                                    |
| `docker compose build`                               | not run | daemon blocked by disabled WSL 2         |

The first new contract run failed during collection because the root package did
not expose `@xianyu/config`; source-relative imports fixed it without changing
dependencies. The next run failed because the expected Compose occurrence count
was 5 instead of the actual 6; the assertion was corrected. One lint run then
identified a JSX `data-*` assignment; the Web build identifier was changed to a
queryable `id` plus visible text. Final contract, lint, typecheck, build, and E2E
runs all passed.

## Infrastructure and flows

The disposable database `xianyu_codex02_e1fa898` started with zero public tables.
All migrations applied from the checkpoint. API, Worker, and Web are currently
started from `42cbe6c`; API live/ready, Worker heartbeat metadata, and the Web
bundle all expose that SHA. Ready reports PostgreSQL, Memurai, and Worker `ok`.

Native acceptance results:

- CSV: 2 rows -> 1 success and 1 `INVALID_NUMBER`; repeated content returned the
  same batch instead of creating duplicate products.
- Content risk: a synthetic BLOCK rule matched once, then no longer blocked after
  disable.
- Cancellation: stopped at 100/20,000 and reached `CANCELLED`.
- Recovery: old Worker stopped at checkpoint 250; replacement Worker with the
  same SHA completed 10,000/10,000 with checkpoint sequence 200.

The recovery wrapper produced no trustworthy summary after terminating the old
launcher, so it was not treated as proof by itself. PostgreSQL terminal state,
checkpoint sequence, BullMQ completion, replacement heartbeat, and Worker log
were checked directly.

## Docker boundary and recovery

Docker CLI 29.6.2 and Compose 5.3.1 are installed on D:. Compose configuration
parses, and the migration service gates API and Worker on
`service_completed_successfully`. WSL 2 and the Docker daemon are not enabled, so
image builds and Compose runtime were not executed or claimed.

To resume the verified native runtime:

1. Start the existing PostgreSQL and Memurai services on D:.
2. Run migrations against `xianyu_codex02_e1fa898`.
3. Build with both `BUILD_COMMIT` and `VITE_BUILD_COMMIT` set to the runtime
   checkpoint.
4. Run `D:\DevTools\xianyu-infra\run-worker.ps1`,
   `D:\DevTools\xianyu-infra\run-api.ps1`, and
   `D:\DevTools\xianyu-infra\run-web.ps1`.

## Remote closure

- Pull request: `2`
- CI run: `30193341158`
- Gates: Ubuntu static, Windows static, and integration all succeeded.
- Main merge: `57705b80505f6e192ffb5ad8a864a9f504f01d06`
- Local Docker daemon startup remains unclaimed; CI verified Compose configuration
  and build.

The integration worktree is now superseded by main and can be removed after
archival; its branch remains a recovery point.
