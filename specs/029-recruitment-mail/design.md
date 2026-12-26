# 029 招聘邮件识别与申请进展跟踪设计

> 状态：In Progress

## 领域与持久化

recruitment 拥有三类事实：mail_message_refs 保存最小消息身份和处理状态，job_applications 保存申请聚合，application_events 保存不可变事件。邮件不改变官网职位生命周期。非敏感邮箱配置与游标分别保存至受控本地文件并原子替换；凭据通过独立加密仓储，SQLite、普通备份和日志均不得包含秘密。[ADR-0055](../../docs/adr/0055-recruitment-mail-ingestion-and-privacy-boundary.md)、[ADR-0056](../../docs/adr/0056-encrypted-mail-credential-file.md)

## 连接器与增量

| 连接器 | 只读授权 | 消息身份和增量位置 |
| --- | --- | --- |
| Gmail | OAuth，gmail.readonly | Gmail 消息 ID 去重；按已选标签回溯，以 historyId 续读。 |
| Microsoft Graph | 委派 OAuth，User.Read 识别当前邮箱，Mail.Read 读取邮件 | 每个选定文件夹独立推进 delta 游标，使用 ImmutableId 标识消息。 |
| IMAP | TLS 与应用专用密码 | 文件夹、UIDVALIDITY 和 UID 共同标识消息；UIDVALIDITY 变化时在窗口内重建。 |

默认仅回溯收件箱最近 30 天，可配置至 365 天。游标失效按有界窗口重建，消息丢失时仅在安全身份匹配后恢复；授权失效、消息不可达与上游限流分别处理。

## OAuth 续期

Gmail 与 Microsoft Graph 共用按需续期逻辑，不新增定时器。请求前检查访问令牌有效期，按凭据引用合并并发刷新。收到 401 后优先复用已经更新的令牌，否则刷新，再重试原请求一次。

刷新成功后将访问令牌、到期时间和轮换后的刷新令牌一并写入加密凭据库。提供商未返回新刷新令牌时保留原值。网络异常交由任务重试，刷新授权失效或重试后仍返回 401 时报告需要重新授权。

## 同步与分类

按启用邮箱幂等对账每日计划。一个 mailboxKey 同时至多一条同步任务，不同邮箱可并行。阶段一发现并登记引用，阶段二在同一租约内逐封读取正文、清洗、粗筛，再由无工具模型分类。每页完成后写检查点，未完成引用可重放；坏消息不丢失后续邮件。忽略附件、远程内容与无关正文。[ADR-0066](../../docs/adr/0066-mailbox-task-consolidation.md)

## 申请与人工审核

规则排除稳定噪声；不确定的招聘候选保留最小引用。确认详情按需重读，自动接受或用户确认时用短事务校验幂等、追加事件并更新申请投影。多个岗位关联有歧义时等待人工选择；乱序到达不回退已知状态。只读日程与岗位进度见 [030 规格](../030-recruitment-calendar/spec.md)、[031 规格](../031-recruitment-progress/spec.md)。

## 设置、隐私与测试

选择 Gmail 或 Microsoft 时同步打开独立窗口，断开 `opener` 后再进入授权页。回调通过本次授权专用的同源 `BroadcastChannel` 传递结果，原页成功后重新读取脱敏邮箱列表。选择 IMAP 时展开表单。

普通快照脱敏，仅用户主动查看 IMAP 授权码时使用无缓存受控接口，OAuth 令牌禁止回传。断开时停用计划并移除凭据，保留或删除派生数据由用户选择。用脱敏夹具覆盖游标过期、正文不可达、重复发现、重试、确认竞争、删除和备份边界。

邮件 AI 处理在设置页默认关闭，只有用户显式开启且模型配置有效时才允许候选正文进入分类 Agent；开关沿用 `[mail].modelMode` 的 `off/configured` 值，不改变规则粗筛和待确认保留语义。
