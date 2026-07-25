# 平台能力矩阵

所有能力默认 `DENIED`。只有官方资质、应用权限、用户授权和部署开关全部满足后，才可调整。

| 能力                 | 默认   | 首版替代方式                       | 官方接入前置条件             |
| -------------------- | ------ | ---------------------------------- | ---------------------------- |
| listing.read         | DENIED | 用户手工录入或导入自己的资料       | 明确的官方读取 scope         |
| listing.write        | DENIED | 生成发布包，由本人在官方客户端操作 | 官方写 scope + payload 审批  |
| inventory.read/write | DENIED | 工作台内部库存台账                 | 若平台提供并授权再接入       |
| order.read           | DENIED | 手工或文件导入                     | 官方订单 scope +数据用途确认 |
| order.fulfill        | DENIED | 履约提醒                           | 官方写 scope +逐单审批       |
| refund.create        | DENIED | 售后提醒                           | 官方写 scope +逐单审批       |
| conversation.read    | DENIED | 用户主动粘贴必要上下文             | 官方消息 scope +隐私治理     |
| conversation.reply   | DENIED | 生成回复草稿，由本人手工发送       | 官方写 scope +逐条审批       |
| promotion.write      | DENIED | 只做活动建议                       | 官方推广能力 +逐次审批       |

代码中不存在 `WRITE_AUTO` 模式。官方权限不足时必须 fail closed，不能切换到 Cookie、私有接口、爬虫或 RPA。
