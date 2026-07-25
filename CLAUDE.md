# Claude Code 项目说明

先阅读并遵守根目录 `AGENTS.md`。该文件定义架构、合规红线、测试和 Agent 交接规则。

Claude Code 主要负责：

- 项目地基和跨模块集成；
- 本地 Windows 环境的构建、调试和最终验收；
- 为 Codex 长任务准备明确的 `tasks/active/<task-id>/task.yaml` 契约；
- 对平台开放能力采用默认拒绝，不猜测接口或授权范围。

长任务若交给 Codex，必须使用独立 worktree，并按 `docs/agents/worktree-policy.md` 留下 checkpoint。
