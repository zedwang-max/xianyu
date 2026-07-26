# CODEX-09 Result

Status: completed, merged, and archived. Android operator acceptance remains explicitly pending.

Implementation commit:
`8e52ee58f20e391853eff7b2cc2733b95112ff51`.

Narrow-viewport CI fix:
`082fec4d105fa0b4ff5284f11996e16cf29d7201`.

CODEX-09 turns the existing Web application into a same-origin mobile PWA for the operator's private Tailscale network. It adds install metadata, maskable icons, an offline shell and explicit connectivity state without caching authenticated API or health responses.

The standard Web Share Target accepts selected text as an untrusted temporary draft. It does not infer a type or create a server record until the logged-in operator explicitly confirms `buyer_message` or `sourcing_lead`. The additive mobile inbox is workspace scoped and uses a stable share idempotency key so retries do not create duplicates.

Web Push is optional and uses runtime-only VAPID configuration. Browser subscriptions are stored under authenticated workspace membership, the server trigger accepts only same-origin relative notification paths, and unsupported, denied, or unconfigured states leave the rest of the workbench usable. No VAPID key, browser subscription, real message, platform credential, or user data is committed.

Local validation passed:

- formatting, lint, build, and typecheck;
- 71/71 Vitest tests;
- 31/31 required integration tests with zero skips;
- 24/24 contract tests;
- 8/8 Playwright tests, including manifest, Service Worker cache boundary, share-target confirmation, HTML escaping, offline state, 360px width, authentication, CSV, risk review, and the real queue/Worker flow;
- architecture, compliance, secrets, governance, and `git diff --check`;
- migration `0007` on the development database and all 8 migrations on a disposable empty database with both mobile tables present.

The first shared-Redis test run failed cleanup because the existing main Worker held a test job. Isolated Redis runs passed. The first browser attempt was blocked by a stale build heartbeat, and two later runs exposed that Service Worker-owned fetches bypassed existing Playwright routes. Protected requests now bypass the Service Worker entirely, and the final full browser run passed. Two empty-database helper commands also failed before valid verification because of PowerShell quoting; the final migration and cleanup passed.

Draft PR [#10](https://github.com/zedwang-max/xianyu/pull/10) started Actions run
`30210607182`. Migration, both static matrix jobs, and the required integration job passed. The Playwright job ran all 8 tests and failed one 360px assertion because Linux Chromium reported a 373px document width. The failure was limited to mobile min-content sizing, not share persistence or HTML escaping. Commit `082fec4d105fa0b4ff5284f11996e16cf29d7201` makes small-screen descendants shrinkable, permits safe text wrapping, and wraps inbox metadata. The focused mobile PWA suite then passed 3/3 locally.

Pull request 10 head `f574b354a2e228b7a1a88078203ecf376c9f6fd2` passed all five jobs in Actions run `30210975544`: migration, Ubuntu static, Windows static, integration including Docker Compose build, and Playwright with 8/8 tests. The pull request was marked ready and merged to main as `656d7cb5b00b903256bb6f884235d5e2105b0ad8`.

## Android operator acceptance still required

CI cannot verify the Android Chrome installation UI, system share sheet, or delivery through a real browser push service. The operator must:

1. Open `https://zedwang.taild1567b.ts.net/` on the enrolled Android phone and confirm there is no certificate warning.
2. Install the app from Chrome and confirm the home-screen launch uses standalone display.
3. Share harmless test text from another app, select the workbench, confirm no record exists before choosing a kind, then save exactly one record.
4. Repeat or retry the same share and confirm it does not create a duplicate.
5. Configure VAPID only in the server environment, grant notification permission, subscribe, trigger a test notification, and confirm tapping it opens the mobile inbox.
6. Repeat with notification permission denied and confirm the rest of the app remains usable.
7. Disconnect Tailscale briefly and confirm the explicit offline state appears and submit actions stay disabled.
8. Check login, share confirmation, CSV import, and risk review on a narrow phone without horizontal scrolling.

The complete reproduction and phone checklist is in `docs/runbooks/mobile-access.md`. No claim is made that these physical-device checks have already passed.

## Recovery

- Base: `f9613e037782e27501a0d0dc99453170394ebde2`
- Contract: `e73c0e7d7ca946a4680e1f5dffe556c6cbc9a038`
- Implementation: `8e52ee58f20e391853eff7b2cc2733b95112ff51`
- CI fix: `082fec4d105fa0b4ff5284f11996e16cf29d7201`
- Pull request: [#10](https://github.com/zedwang-max/xianyu/pull/10)
- First Actions run: `30210607182` (Playwright failed 1/8; all prerequisite jobs passed)
- Pull request head: `f574b354a2e228b7a1a88078203ecf376c9f6fd2`
- Successful Actions run: `30210975544`
- Merge commit: `656d7cb5b00b903256bb6f884235d5e2105b0ad8`
- Branch: `agent/CODEX-09-mobile-pwa`
- Worktree: `D:\productivity\xianyu-worktrees\CODEX-09-mobile-pwa`

Set `DATABASE_URL` and an isolated `REDIS_URL`, run `corepack pnpm db:migrate`, and repeat the commands from `task.yaml`. The complete deliverable is recoverable from the merge commit above; physical-device claims still require the Android checklist.
