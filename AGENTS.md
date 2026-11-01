# Agent 工程规范

## 产品边界

本项目是卖家经营辅助工作台，不是自动上架、群控、批量私信、采集搬运或风控规避工具。

禁止：

- 保存或处理闲鱼密码、Cookie、短信验证码、扫码会话；
- 调用未公开或未获授权的平台接口；
- 使用爬虫、浏览器注入、WebSocket 逆向、RPA 代操作；
- 批量骚扰、刷浏览/收藏/销量/评价、养号；
- 无人工确认的发布、改价、回复、发货、退款或促销操作；
- 因官方权限申请失败而降级到私有接口或模拟客户端。

## 架构边界

- `packages/domain` 不得依赖 Fastify、React、数据库、Redis 或具体平台 SDK。
- 所有外部平台动作只能走 `PlatformActionOrchestrator` 和 `PlatformAdapterRegistry`。
- 平台能力默认 `DENIED`。写操作还需部署开关、官方 scope 和 payload 级审批同时通过。
- 数据库是后台任务真实状态源；Redis/BullMQ 只负责调度。
- AI 输出始终是草稿，不能直接触发平台副作用。

## 修改规则

- 先读取任务契约中的 `allowed_paths` 和 `forbidden_paths`。
- 不扩大任务范围，不顺手重构无关模块。
- 根配置和共享数据库 schema 为串行修改区。
- 不提交真实用户数据、密钥、token、日志或素材。
- 不猜测平台 API、模型 ID、授权 scope 或协议含义；缺少证据时停止并报告。

## 必须验证

常规改动至少运行：

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

涉及数据库、队列或动作适配器时还需运行相应 integration/contract 测试。涉及 UI 时运行 Playwright。

## Agent 停止条件

遇到以下情况必须停止等待人工决策：新增平台 scope、猜测端点、处理 Cookie/验证码、改变审批策略、破坏性迁移、真实密钥/用户数据入库、任务范围冲突、平台规则边界变化。

## Cloud Agent

Cloud Agent 不使用 Docker Desktop。Node.js 24 与 pnpm 11.17 位于 `/usr/local/bin`，登录 shell 会把该目录放在 PATH 最前。PostgreSQL 17 和 Redis 使用 `.env.example` 的默认地址；角色 `xianyu` 是超级用户，集成测试才能创建临时数据库。

环境启动脚本会执行迁移，并在 tmux 会话 `xianyu-dev` 里启动 API、worker，以及绑定 `127.0.0.1:5173` 的 Vite。在 Linux 上直接执行 `pnpm dev` 时，Vite 默认只监听 IPv6 localhost，需要：

```bash
pnpm --filter @xianyu/web dev -- --host 127.0.0.1 --port 5173
```

`pnpm typecheck` 依赖各包已生成的 `dist` 声明文件，先执行 `pnpm build`。运行 `pnpm test` 前先停止 `xianyu-dev`，否则正在运行的 worker 会锁住集成测试创建的队列任务。

本地第一个账号使用环境变量 `BOOTSTRAP_INVITE_CODE=local-cloud-agent-invite`。

## 长任务

每个长任务使用 `tasks/active/<task-id>/` 的任务契约、状态和 checkpoint；一任务一分支一 worktree。详见 `docs/agents/`。
