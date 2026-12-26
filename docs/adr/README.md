# 架构决策索引

独立保留仍约束模块依赖、数据所有权、进程职责、技术选型或隐私边界的决定。每份记录写清选择、理由和代价。同一问题的后续决策承接仍有效的约束；单功能实现细节归入对应设计，退役编号保留下方映射。

## 现行决策

| 编号 | 决策 |
| --- | --- |
| 0002 | [SQLite 与本地文件存储](./0002-sqlite-local-storage.md) |
| 0004 | [插件式官网来源适配器](./0004-source-adapter-boundary.md) |
| 0005 | [确定性业务规则与受控模型调用](./0005-deterministic-agent-boundary.md) |
| 0009 | [逻辑招聘渠道与物理官网来源分离](./0009-logical-channels-and-physical-sources.md) |
| 0012 | [通用事件、文件实体与职位原始数据的保留边界](./0012-final-storage-convergence.md) |
| 0016 | [版本化简历模板与 Worker PDF 导出](./0016-resume-template-rendering-and-export.md) |
| 0020 | [SQLite 阈值维护与跨进程写入保护](./0020-sqlite-automatic-maintenance.md) |
| 0024 | [按列表完整性选择职位详情取得方式](./0024-required-job-detail.md) |
| 0045 | [招聘平台职位生命周期与采集职责](./0045-platform-job-lifecycle-and-tasks.md) |
| 0051 | [职位只保留当前内容，派生结果绑定输入](./0051-current-job-content-only.md) |
| 0052 | [网友面经研究的执行模式与证据边界](./0052-community-research-execution-modes.md) |
| 0054 | [Worker 共享浏览器 CDP 传输](./0054-worker-shared-cdp-transport.md) |
| 0055 | [招聘邮件采用独立事件域、本地增量轮询与最小持久化](./0055-recruitment-mail-ingestion-and-privacy-boundary.md) |
| 0056 | [邮箱凭据采用跨平台 AES-GCM 加密文件](./0056-encrypted-mail-credential-file.md) |
| 0057 | [运行参数统一使用工作区 .env](./0057-workspace-dotenv-runtime-config.md) |
| 0058 | [以最低版本声明 Node 支持范围](./0058-node-minimum-version.md) |
| 0059 | [模型请求账本独立于 Agent 运行](./0059-model-request-ledger.md) |
| 0060 | [用内容身份替代业务版本选择](./0060-content-based-execution-identity.md) |
| 0061 | [同步任务分阶段合并自动评分](./0061-staged-sync-task-with-scoring-stage.md) |
| 0063 | [通用 AI 会话与本地项目](./0063-ai-sessions-and-local-projects.md) |
| 0065 | [单宿主与有界动态任务线程池](./0065-single-host-dynamic-thread-pool.md) |
| 0066 | [招聘邮件识别并入邮箱同步任务](./0066-mailbox-task-consolidation.md) |
| 0067 | [按任务步骤恢复 Agent 执行](./0067-scoped-agent-recovery.md) |
| 0068 | [日志文件单写入者与跨线程诊断](./0068-structured-log-ownership.md) |
| 0070 | [职位分页的数据库内评分组合](./0070-page-bounded-job-scores.md) |
| 0071 | [编译期行业包与跨行业共享来源](./0071-shared-industry-members.md) |
| 0072 | [招聘平台作为静态内置插件发布](./0072-builtin-platform-plugins.md) |
| 0073 | [内置扩展的启用状态](./0073-extension-activation.md) |
| 0074 | [按业务能力划分四个模块](./0074-business-module-boundaries.md) |
| 0075 | [按资源与业务执行边界共享逻辑任务队列](./0075-shared-logical-task-queues.md) |
| 0076 | [有界页面缓存与宿主变更通知](./0076-web-query-cache.md) |
| 0077 | [渠道同步与详情批次的调度边界](./0077-sync-task-granularity.md) |
| 0078 | [数据目录独立保存 TOML 运行参数](./0078-data-root-toml.md) |
| 0079 | [日志诊断与跨进程保留](./0079-log-diagnostics.md) |
| 0080 | [Web 直接执行 AI 会话与瞬时流式草稿](./0080-direct-ai-conversation-streaming.md) |
| 0081 | [AI 对话项目与本地角色](./0081-ai-projects-and-prompts.md) |
| 0082 | [直接返回清理预览](./0082-direct-cleanup-preview.md) |

## 历史编号

下表给出原记录的现行入口。旧正文可按原文件名查阅 Git 历史。0025 至 0036 的平台决策在提交 `8b62739` 中合并；未使用的编号保持空缺。

| 原编号与主题 | 承接位置 |
| --- | --- |
| 0001 TypeScript 模块化单体 | [按业务能力划分四个模块](0074-business-module-boundaries.md) |
| 0003 独立 Worker 与 SQLite 持久化队列 | [单宿主与有界动态任务线程池](0065-single-host-dynamic-thread-pool.md) |
| 0006 来源事实、标准化事实与推导结果分层 | [职位只保留当前内容，派生结果绑定输入](0051-current-job-content-only.md) |
| 0007 Node 24 LTS 与包依赖边界 | [模块边界](0074-business-module-boundaries.md)、[Node 最低版本](0058-node-minimum-version.md) |
| 0008 官网列表同步与职位详情补全解耦 | [按列表完整性选择职位详情取得方式](0024-required-job-detail.md) |
| 0010 面试准备数据与外部 Agent 边界 | [通用 AI 会话与本地项目](0063-ai-sessions-and-local-projects.md)、[面经研究](./0052-community-research-execution-modes.md) |
| 0011 以通用事件和文件—实体模型收敛专用表 | [通用事件、文件实体与职位原始数据的保留边界](0012-final-storage-convergence.md) |
| 0013 深档文档取证与本机 Codex 面经研究执行 | [通用 AI 会话与本地项目](0063-ai-sessions-and-local-projects.md)、[面经研究](./0052-community-research-execution-modes.md) |
| 0014 匿名隔离浏览器与受限 Codex 研究工具边界 | [网友面经研究的执行模式与证据边界](0052-community-research-execution-modes.md) |
| 0015 Worker 预采集证据与无网络 Agent 研究 | [网友面经研究的执行模式与证据边界](0052-community-research-execution-modes.md) |
| 0017 网友面经来源正文仅用于瞬时核验 | [网友面经研究的执行模式与证据边界](0052-community-research-execution-modes.md) |
| 0018 项目拷打问题由 Web 同步生成 | [通用 AI 会话与本地项目](0063-ai-sessions-and-local-projects.md) |
| 0019 任务诊断写入投影与批量读取 | [003 设计](../../specs/003-task-worker/design.md) |
| 0021 Agent 业务校验与评分阶段恢复 | [按任务步骤恢复 Agent 执行](0067-scoped-agent-recovery.md) |
| 0022 简历编辑画布的 WebKit 事件边界 | [025 设计](../../specs/025-resume-template-export/design.md) |
| 0023 官网原始请求运行时驱动 | [026 设计](../../specs/026-official-source-wave-two/design.md) |
| 0046 招聘平台浏览器会话、隔离与窗口所有权 | [Worker 共享浏览器 CDP 传输](0054-worker-shared-cdp-transport.md) |
| 0047 智联与前程无忧的 HTTP 协议初始化 | [028 设计](../../specs/028-recruitment-platforms/design.md) |
| 0048 BOSS 默认浏览器辅助传输与页面生命周期 | [028 设计](../../specs/028-recruitment-platforms/design.md) |
| 0049 BOSS 显式 HTTP 的有界重试与会话恢复 | [028 设计](../../specs/028-recruitment-platforms/design.md) |
| 0050 前程无忧自建页以正常分页产生下一批签名模板 | [028 设计](../../specs/028-recruitment-platforms/design.md) |
| 0053 招聘平台按资料意向岗位逐词搜索 | [028 规格](../../specs/028-recruitment-platforms/spec.md) |
| 0056 Agent 行为版本格式与变更授权 | [用内容身份替代业务版本选择](0060-content-based-execution-identity.md) |
| 0062 CLI 与 Web 共用中央任务调度服务 | [单宿主与有界动态任务线程池](0065-single-host-dynamic-thread-pool.md) |
| 0064 Web 停止级联停止中央任务服务 | [单宿主与有界动态任务线程池](0065-single-host-dynamic-thread-pool.md) |
| 0069 编译期可组合招聘行业来源包 | [编译期行业包与跨行业共享来源](0071-shared-industry-members.md) |
