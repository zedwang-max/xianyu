# Windows 本地开发

## 前置环境

- Node.js 24+
- pnpm 11+
- Git
- Docker Desktop（当前机器尚未检测到 Docker，需要安装后才能运行 PostgreSQL/Redis 和完整集成验证）

## 启动

```powershell
Copy-Item .env.example .env.local
docker compose -f infra/docker-compose.yml up -d postgres redis
pnpm install
pnpm db:migrate
pnpm dev
```

## 健康检查

- `GET http://127.0.0.1:3000/health/live`
- `GET http://127.0.0.1:3000/health/ready`
- `http://127.0.0.1:5173`

`ready` 只有在 PostgreSQL、Redis 和 Worker 心跳都正常时返回 200。
