# 模块边界

依赖方向：`domain <- application <- api/worker`，平台与 AI 通过端口接入。

- `domain`：纯业务状态和规则。
- `application`：命令、查询、审批与动作编排。
- `platform`：适配器端口和能力发现，不含业务决策。
- `ai`：只生成草稿。
- `db`：schema 和 repository。
- `queue`：队列连接和调度。

所有外部平台副作用只能走 `PlatformActionOrchestrator -> PlatformAdapterRegistry`。架构检查会阻止 domain 引用 Web、API、数据库、Redis 或平台客户端。
