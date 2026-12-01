# 架构决策记录索引

- [ADR-0022：简历编辑画布的 WebKit 事件边界](./0022-resume-studio-webkit-event-boundary.md)

- [ADR-0001：TypeScript 模块化单体（已被 ADR-0007 替代）](./0001-typescript-modular-monolith.md)
- [ADR-0002：SQLite 与本地文件存储](./0002-sqlite-local-storage.md)
- [ADR-0003：独立 Worker 与 SQLite 持久化队列](./0003-persistent-worker-queue.md)
- [ADR-0004：插件式官网来源适配器](./0004-source-adapter-boundary.md)
- [ADR-0005：确定性管道优先与轻量 Agent](./0005-deterministic-agent-boundary.md)
- [ADR-0006：来源事实、标准化事实与推导结果分层](./0006-fact-and-derivation-layers.md)
- [ADR-0007：Node 24 LTS 与包依赖边界](./0007-runtime-and-package-boundaries.md)
- [ADR-0008：官网列表同步与职位详情补全解耦](./0008-deferred-source-detail-enrichment.md)
- [ADR-0009：逻辑招聘渠道与物理官网来源分离](./0009-logical-channels-and-physical-sources.md)
- [ADR-0010：面试准备数据与外部 Agent 边界（已被 ADR-0013 部分取代）](./0010-interview-preparation-and-external-agent-boundaries.md)
- [ADR-0011：以通用事件和文件—实体模型收敛专用表（已被 ADR-0012 部分取代）](./0011-generic-events-and-file-entities.md)
- [ADR-0012：删除原始职位归档与 FTS 并固定文件实体命名](./0012-final-storage-convergence.md)
- [ADR-0013：深档文档取证与本机 Codex 面经研究执行（已被 ADR-0014、ADR-0018 部分取代）](./0013-deep-drill-and-codex-research-execution.md)
- [ADR-0014：匿名隔离浏览器与受限 Codex 研究工具边界（已被 ADR-0015 部分取代）](./0014-isolated-browser-research-boundary.md)
- [ADR-0015：Worker 预采集证据与无网络 Agent 研究](./0015-worker-collected-research-evidence.md)
- [ADR-0016：版本化简历模板与 Worker PDF 导出](./0016-resume-template-rendering-and-export.md)
- [ADR-0017：网友面经来源正文仅用于瞬时核验](./0017-transient-community-source-verification.md)
- [ADR-0018：项目拷打问题由 Web 同步生成](./0018-synchronous-project-question-generation.md)

ADR 一经 Accepted 通常不直接改写历史结论；后续决策变更通过新 ADR 说明。

- [ADR-0019：任务诊断写入投影与批量读取](./0019-task-diagnostic-projection.md)

- [ADR-0020：SQLite 阈值维护与跨进程写入保护](./0020-sqlite-automatic-maintenance.md)
- [ADR-0021：Agent 业务校验与评分阶段恢复](./0021-agent-output-validation-and-score-recovery.md)
- [ADR-0023：官网原始请求运行时驱动](./0023-official-runtime-source-driver.md)
- [ADR-0024：列表无正文时先取得必需详情再入库](./0024-required-job-detail.md)
- [ADR-0045：招聘平台职位生命周期与任务](./0045-platform-job-lifecycle-and-tasks.md)
- [ADR-0046：招聘平台浏览器会话、隔离与窗口所有权](./0046-platform-browser-session-and-windows.md)
- [ADR-0047：智联与前程无忧的 HTTP 协议初始化](./0047-platform-http-protocol-initialization.md)
- [ADR-0048：BOSS 默认浏览器辅助传输与页面生命周期](./0048-boss-browser-default-and-page-lifecycle.md)
- [ADR-0049：BOSS 显式 HTTP 的有界重试与会话恢复](./0049-boss-http-recovery-and-retries.md)
- [ADR-0052：网友面经采用三种研究执行模式](./0052-community-research-execution-modes.md)
- [ADR-0054：Worker 共享浏览器 CDP 传输](./0054-worker-shared-cdp-transport.md)
- [ADR-0055：招聘邮件采用独立事件域、本地增量轮询与最小持久化](./0055-recruitment-mail-ingestion-and-privacy-boundary.md)
- [ADR-0056：邮箱凭据采用跨平台 AES-GCM 加密文件](./0056-encrypted-mail-credential-file.md)
- [ADR-0057：运行参数统一使用工作区 .env](./0057-workspace-dotenv-runtime-config.md)

- [ADR-0058：以最低版本声明 Node 支持范围](./0058-node-minimum-version.md)
- [ADR-0059：模型请求账本独立于 Agent 运行](./0059-model-request-ledger.md)
- [ADR-0060：用内容身份替代业务版本选择](./0060-content-based-execution-identity.md)
- [ADR-0061：同步任务分阶段合并自动评分](./0061-staged-sync-task-with-scoring-stage.md)
- [ADR-0062：CLI 与 Web 共用中央任务调度服务](./0062-central-task-scheduler.md)
- [ADR-0063：通用 AI 会话与本地项目](./0063-ai-sessions-and-local-projects.md)
- [ADR-0064：Web 停止级联停止中央任务服务](./0064-web-stop-cascades-to-task-service.md)

- [ADR-0065：单宿主与有界动态任务线程池](./0065-single-host-dynamic-thread-pool.md)
- [ADR-0066：招聘邮件识别并入邮箱同步任务](./0066-mailbox-task-consolidation.md)

- [ADR-0067：按任务步骤恢复 Agent 执行](./0067-scoped-agent-recovery.md)

- [ADR-0068：日志文件单写入者与跨线程诊断](./0068-structured-log-ownership.md)
- [ADR-0069：编译期可组合招聘行业来源包](./0069-compiled-industry-source-packages.md)
- [ADR-0070：职位分页的数据库内评分组合](./0070-page-bounded-job-scores.md)
- [ADR-0071：行业插件共享公司与官网来源](./0071-shared-industry-members.md)

- [ADR-0072：招聘平台作为静态内置插件发布](./0072-builtin-platform-plugins.md)
