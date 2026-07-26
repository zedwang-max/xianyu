# 安卓 PWA 私网访问

本运行手册只建立 tailnet 内的 HTTPS 访问，不启用 Tailscale Funnel，也不向公网开放服务。Web 与 API 必须保持同源，否则现有 httpOnly Cookie 登录不会按设计工作。

## 前置条件

- 服务器与安卓手机安装 Tailscale、登录同一 tailnet，且 ACL 允许手机访问服务器。
- tailnet 已启用 MagicDNS 与 HTTPS certificates。
- 服务器节点的 MagicDNS 名称为 `zedwang.taild1567b.ts.net`；换机器时以新节点的实际 MagicDNS 名称替换。
- PostgreSQL、Redis、API、Worker 和 Web 已在服务器本机启动，监听地址分别保持在 `127.0.0.1`。
- `apps/web/.env` 从 `.env.example` 复制，`VITE_API_BASE_URL=` 保持为空，确保浏览器请求相对路径 `/api/...` 与 `/health/...`。
- 生产式 HTTPS 访问应让 API 使用 `NODE_ENV=production`，从而给登录 Cookie 添加 `Secure` 属性。

## 配置同源路径

以下命令使用当前 Tailscale Serve CLI 的 `--set-path` 形式。`--bg` 会让配置在后台持久运行：

```powershell
tailscale serve --bg --https=443 http://127.0.0.1:5173
tailscale serve --bg --https=443 --set-path=/api http://127.0.0.1:3000
tailscale serve --bg --https=443 --set-path=/health http://127.0.0.1:3000
tailscale serve status
```

期望的私网拓扑：

```text
https://zedwang.taild1567b.ts.net/
├── /        -> http://127.0.0.1:5173
├── /api     -> http://127.0.0.1:3000
└── /health  -> http://127.0.0.1:3000
```

不要运行 `tailscale funnel`。若需撤销本机所有 Serve 映射，应先确认没有其他服务共用该配置，再由运营者执行 `tailscale serve reset`。

## 新机器复现

1. 安装 Tailscale，登录与手机相同的 tailnet，并在管理控制台确认 MagicDNS 和 HTTPS certificates 已启用。
2. 安装项目要求的 Node.js、pnpm、PostgreSQL 与 Redis，克隆仓库并安装依赖。
3. 从 `.env.example` 创建本机配置；不得提交数据库密码、邀请码、VAPID 私钥或真实会话。
4. 运行数据库迁移，再启动 API、Worker 和 Web：

   ```powershell
   corepack pnpm install
   corepack pnpm db:migrate
   corepack pnpm build
   corepack pnpm dev
   ```

5. 执行上一节三条 `tailscale serve` 命令并用 `tailscale serve status` 检查路径。
6. 在已加入同一 tailnet 的安卓 Chrome 中打开新节点的 `https://<MagicDNS 名称>/`，登录后再执行安装、分享与通知验收。

Vite 只额外允许 `.ts.net` 主机后缀，不允许任意 Host。API 与 Web 本机端口无需也不应暴露到局域网或公网。

## 配置 Web Push

VAPID 密钥只在运行环境中保存。可以用已安装的 `web-push` CLI 生成一次密钥；不要把命令输出写入仓库、任务记录或日志：

```powershell
corepack pnpm --filter @xianyu/api exec web-push generate-vapid-keys --json
$env:VAPID_PUBLIC_KEY="<生成的公钥>"
$env:VAPID_PRIVATE_KEY="<生成的私钥>"
$env:VAPID_SUBJECT="mailto:<运营者邮箱>"
```

三项必须同时设置。未配置、浏览器不支持或用户拒绝通知权限时，Web 页面会明确显示降级状态，但登录、导入、风险检测和移动收件箱仍可使用。

服务端触发测试通知的入口是认证后的 `POST /api/mobile/push/send`。请求必须带当前登录 Cookie 与可信 workspace 选择头，通知打开路径只能是同源相对路径。Web 页面上的“发送测试通知”按钮使用同一入口。

## 自动检查

```powershell
curl.exe -I https://zedwang.taild1567b.ts.net/
curl.exe https://zedwang.taild1567b.ts.net/manifest.webmanifest
curl.exe https://zedwang.taild1567b.ts.net/health/ready
```

未登录访问 `/api/auth/session` 应返回 `401`。Service Worker 只缓存 Web 壳和静态资源，不缓存 `/api`、`/health`、非 GET 请求或认证响应体。

## 安卓人工验收

以下项目依赖真实安卓系统分享面板、Chrome 安装 UI 和系统通知，CI 不能替代：

1. Chrome 打开 MagicDNS HTTPS 地址，确认地址栏无证书警告。
2. 从浏览器菜单执行“添加到主屏幕”或“安装应用”，从桌面图标以 standalone 模式启动。
3. 从浏览器、闲鱼或抖音选择一段无敏感数据的测试文本，调用系统“分享”，选择“经营工作台”。
4. 确认页面只显示分享草稿，未自动保存；分别选择“买家消息”或“选品线索”后保存。
5. 连续重复确认或因网络重试时，确认同一次分享只产生一条收件箱记录。
6. 授予通知权限，订阅推送并点击“发送测试通知”；确认通知送达，点击后打开移动收件箱。
7. 拒绝通知权限再检查一次，确认其他功能仍可使用。
8. 暂停 Tailscale 或断网，确认出现明确离线提示且提交按钮不可用；恢复连接后重新提交。
9. 在 360px 左右的窄屏设备上检查登录、分享确认、导入和风险检测，无横向滚动。
