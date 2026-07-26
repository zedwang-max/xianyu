# Completed 任务归档

任务只有满足以下条件才从 `tasks/active/<task-id>/` 移到
`tasks/completed/<task-id>/`：

1. `state.json` 为 `completed`，`result.md` 与实际测试、PR 和阻塞一致；
2. 最终 checkpoint 写明可恢复 commit、验证命令、退出码和遗留限制；
3. 依赖已经合入 main，或明确记录为被后续已合并任务取代；
4. `task.yaml` 含非空 `approved-by`，且内容修改已独立提交；
5. 工作区没有未保护的任务成果、真实凭据或用户数据。

归档使用保持 blob 不变的目录重命名。纯粹把同一份 `task.yaml` 从
`tasks/active/` 移到 `tasks/completed/` 可以和该任务的 state、checkpoint
和 result 一起提交；不得在归档 commit 中偷偷改变契约内容。

删除 worktree 前必须记录：

- branch、HEAD 和 `git status --short --untracked-files=all`；
- branch 相对 main 的 `git cherry` 结果；存在 `+` 时禁止删除；
- 所有 untracked 文件的分类。生成文件可以删除，用户数据和未知文件必须停止；
- main/PR merge commit，以及从它恢复 worktree 的命令。

只删除 worktree，不删除恢复分支，不 force-push。恢复示例：

```powershell
git worktree add D:\productivity\xianyu-worktrees\<task-id> agent/<task-branch>
```

归档后运行 `pnpm governance:check`、`pnpm test:contract` 和
`git diff --check`。
