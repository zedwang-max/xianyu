# Codex 长任务契约

进行中的任务放在 `tasks/active/<task-id>/`，必须包含 `task.yaml`、`state.json`、`checkpoints/` 和 `result.md`。已完成任务按 [归档流程](completed-task-archive.md) 整体移动到 `tasks/completed/<task-id>/`。

`task.yaml` 至少定义：目标、业务背景、允许路径、禁止路径、非目标、依赖、约束、验收标准、必跑命令、安全/合规事项、回滚方案和非空的 `approved-by`。禁止使用“完善模块”这类无边界描述。

`task.yaml` 的内容变更必须独立提交：该 commit 中只能包含一个或多个 `task.yaml`，不能夹带实现、状态或结果文件。只有内容完全相同、由 `tasks/active/` 移到 `tasks/completed/` 的归档重命名可以和同任务的其他归档文件一起提交。先提交批准后的契约，再开始实现。

恢复顺序：

1. 阅读 `AGENTS.md`；
2. 阅读任务 `task.yaml` 和 `state.json`；
3. 阅读最近 checkpoint；
4. 检查 `git status`、`git diff` 和测试输出；
5. 从 `resumeInstruction` 继续。

Checkpoint 只记录恢复必需事实：已完成内容、修改文件、关键决策、失败测试、下一命令、风险与阻塞。

CI 运行 `pnpm governance:check`，校验：

- 受 Git 跟踪的任务契约均有 `approved-by`；
- 当前变更历史中的契约内容修改是独立 commit；
- docs/tasks 中 12–40 位、包含十六进制字母的 commit-like hash 可由
  `git cat-file -e <hash>^{commit}` 解析。
