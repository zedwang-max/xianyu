# Worktree 规范

- 主仓库：`D:\productivity\xianyu`。
- Agent worktree：`D:\productivity\xianyu-worktrees\<task-id>`。
- 分支：`agent/<task-id>-<slug>`。
- 一任务一分支一 worktree，不允许多个 Agent 共用。
- 不在 `main` 上运行长任务，不 force-push，不改写其他 Agent 的提交。
- 根配置和共享数据库 schema 为串行修改区；迁移编号由任务分配。
- 合并前必须在干净 worktree 重跑任务契约中的全部命令。
- Agent 不自行删除失败现场或 worktree，由集成者决定。
- 已合并任务按 `completed-task-archive.md` 收口；保留分支作为恢复点，只删除
  已证明被 main 包含或补丁等价、且无用户数据的 worktree。
