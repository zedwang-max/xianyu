# 合规来源登记

最后复核：2026-07-25。以下内容是产品设计依据，不是法律意见；商业上线和官方接口接入前应再次复核。

| 来源                                                                                                                                | 页面日期                             | 已确认事实                                                                                       | 产品影响                                                | 证据     |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | -------- |
| [闲鱼开放平台快速接入](https://open.goofish.com/doc/quick-start.html)                                                               | 页面未显示统一发布日期               | 当前接入面向闲鱼运营定向邀请的企业服务商；涉及企业主体一致、AppKey、单独 API 权限和审核          | 普通卖家不能假定拥有商品、订单或消息 API；默认无权限    | 官方，强 |
| [合作方服务端接入](https://open.goofish.com/doc/development/dev/server.html)                                                        | 页面未显示统一发布日期               | 服务端接入依赖第三方应用、OAuth、TOP 权限、闲鱼侧参数/联调，文档要求聚石塔部署和相关数据塔内存储 | 真实平台适配器必须在获得正式资质后单独实施              | 官方，强 |
| [用户授权 xy.authorize](https://open.goofish.com/doc/api/advanced/authorize.html)                                                   | 页面未显示统一发布日期               | 用户授权是独立小程序 API；页面不能证明它自动授予商品、订单或聊天权限                             | OAuth 登录不等于业务 scope                              | 官方，强 |
| [闲鱼社区用户服务协议](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_other/suit_bu1_other201708081618_51146.html)         | 最新版本 2026-05-27；生效 2026-06-15 | 账号仅限本人使用；未经平台同意授权第三方操作或获取账号信息无效                                   | 不托管账号、不代登录，不保存 Cookie/密码/验证码         | 官方，强 |
| [闲鱼社区卖家服务协议](https://terms.alicdn.com/legal-agreement/terms/platform_service/20220929192826912/20220929192826912.html)    | 生效 2025-09-17                      | 限制第三方操作账户、未经授权获取平台/用户数据；信息须真实，不得干扰平台或信用炒作                | 工具只处理用户主动提供的数据；所有外部动作人工确认      | 官方，强 |
| [闲鱼社区法律声明](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_taobao/suit_bu1_taobao202103061039_91765.html)           | 生效 2021-03-17                      | 未经许可不得用机器人、蜘蛛获取、复制、镜像、上传或下载平台内容                                   | 不做平台爬虫、竞品采集和内容镜像                        | 官方，强 |
| [软件许可使用协议](https://terms.alicdn.com/legal-agreement/terms/common_platform_service/20230509172204596/20230509172204596.html) | 最新版本 2026-04-18                  | 限制未经认可第三方软件/插件/外挂登录接入、获取交互数据、伪造指令和规避技术措施                   | 不使用浏览器注入、逆向 WebSocket、私有接口或 RPA 代操作 | 官方，强 |

## 开源项目观察

公开项目如 [XianyuAutoAgent](https://github.com/shaxiu/XianyuAutoAgent)、[xianyu-auto-reply](https://github.com/zhinianboke/xianyu-auto-reply)、[XianYuAssistant](https://github.com/IAMLZY2018/XianYuAssistant) 和 [ai-goofish-monitor](https://github.com/Usagi-org/ai-goofish-monitor) 普遍依赖 Cookie、扫码会话、WebSocket、非官方接口或 Playwright。它们说明市场存在回复、库存、发货、发布和监控需求，但不能作为合规接入依据。本项目只借鉴后台、队列、状态管理等通用架构，不复制其账号接管和平台通信路线。

## 本地内容风险复核

CODEX-08 使用的广告、隐私、网络交易依据及 OpenCC、pinyin-pro 版本与
许可证集中登记在
[本地内容风险词库](content-risk-dictionary.md)。这些来源只支持本地人工
复核提示，不授予平台 API 权限，也不构成法律结论或完整平台禁限售清单。
