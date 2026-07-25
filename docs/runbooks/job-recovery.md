# 后台任务恢复

任务采用至少一次投递和业务幂等：数据库保存状态、租约、心跳和 checkpoint，BullMQ 只负责调度。

恢复步骤：

1. 查询 `job_runs` 当前状态和 `job_checkpoints` 最新记录；
2. 确认旧 Worker 的租约或进程已经结束；
3. 重新向同一队列投递相同 `jobRunId`；
4. Worker 从最新 cursor 继续；
5. 外部动作若处于 `UNCERTAIN`，先运行适配器 reconciliation，禁止盲目重试。

取消请求只在安全 checkpoint 生效，不能把“已请求取消”当作“已停止”。
