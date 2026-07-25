# 闲鱼卖家经营工作台

合规优先的商品资料、草稿、库存、价格建议、发布前检查和履约提醒工作台。

## 当前阶段

项目处于工程地基阶段。默认不连接闲鱼账号，不保存 Cookie、密码或验证码，不调用私有接口，不抓取平台页面，也不执行自动发布、自动回复、改价、发货或退款。

## 技术栈

- TypeScript + pnpm monorepo
- React + Vite
- Fastify
- PostgreSQL + Drizzle
- Redis + BullMQ
- Vitest + Playwright

## 本地启动

1. 安装 Node.js 24+、pnpm 11+ 和 Docker Desktop。
2. 复制 `.env.example` 为 `.env.local`。
3. 启动基础设施：`docker compose -f infra/docker-compose.yml up -d postgres redis`。
4. 安装依赖：`pnpm install`。
5. 执行迁移：`pnpm db:migrate`。
6. 启动应用：`pnpm dev`。

Web 默认位于 `http://127.0.0.1:5173`，API 默认位于 `http://127.0.0.1:3000`。

## 验证

```powershell
pnpm check
pnpm test:contract
pnpm build
```

完整架构、合规边界和 Agent 协作规则见 `AGENTS.md` 与 `docs/`。
