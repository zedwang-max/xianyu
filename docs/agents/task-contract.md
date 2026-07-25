# Codex 长任务契约

每个任务放在 `tasks/active/<task-id>/`，必须包含 `task.yaml`、`state.json`、`checkpoints/` 和 `result.md`。

`task.yaml` 至少定义：目标、业务背景、允许路径、禁止路径、非目标、依赖、约束、验收标准、必跑命令、安全/合规事项和回滚方案。禁止使用“完善模块”这类无边界描述。

恢复顺序：

1. 阅读 `AGENTS.md`；
2. 阅读任务 `task.yaml` 和 `state.json`；
3. 阅读最近 checkpoint；
4. 检查 `git status`、`git diff` 和测试输出；
5. 从 `resumeInstruction` 继续。

Checkpoint 只记录恢复必需事实：已完成内容、修改文件、关键决策、失败测试、下一命令、风险与阻塞。
