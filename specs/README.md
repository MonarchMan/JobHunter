# 功能规格索引

## 三类文档的写法

以 000 工程基础为范例。状态放在文首，需求和任务使用稳定编号。章节按主题命名；修复错号时同步更新引用，已有编号的空缺无需补齐。

| 文档 | 内容 |
| --- | --- |
| [spec.md](./000-engineering-foundation/spec.md) | 状态、依赖和目标，带 ID 的功能与质量需求，可复现的验收场景，以及尚待决定的问题。验收场景写触发条件和可观察结果。 |
| [design.md](./000-engineering-foundation/design.md) | 按机制说明如何满足需求。按需描述模块职责、数据所有权、关键流程、失败与恢复、测试边界。跨规格的取舍链接到 ADR。 |
| [tasks.md](./000-engineering-foundation/tasks.md) | 文首标状态，每行一项可完成的交付，使用勾选框、稳定任务 ID、动作和对应需求 ID。可另列覆盖摘要；完成状态以任务行自身为准。 |

一次执行的日期、命令输出、运行 ID、截图和调试过程从三件套移出。要求交付的专项验收报告独立保留范围、结果、失败和证据，来源研究保留官方依据、分类和已知缺口。

## 规格清单

| 规格 | 能力 | 依赖 |
| --- | --- | --- |
| `000-engineering-foundation` | [Workspace、包边界和质量门禁](./000-engineering-foundation/spec.md) | 无 |
| `001-domain-model` | [核心类型、状态和不变量](./001-domain-model/spec.md) | 000 |
| `002-sqlite-persistence` | [SQLite、文件、迁移、查询与备份基础](./002-sqlite-persistence/spec.md) | 001 |
| `003-task-worker` | [持久化任务、计划、租约和恢复](./003-task-worker/spec.md) | 001, 002 |
| `004-source-adapter-contract` | [官网适配器 SDK 与契约测试](./004-source-adapter-contract/spec.md) | 001 |
| `005-job-sync-pipeline` | [官网发现、归一化、当前职位与缺失判定](./005-job-sync-pipeline/spec.md) | 001–004 |
| `006-first-party-sources` | [首批 10 家官网调查与适配器交付](./006-first-party-sources/spec.md) | 004, 005 |
| `007-resume-profile` | [简历导入、画像提取与人工确认](./007-resume-profile/spec.md) | 001–003, 008 |
| `008-agent-runtime` | [模型调用、结构化输出与执行恢复](./008-agent-runtime/spec.md) | 001–003 |
| `009-job-matching` | [资格筛选、职位分析、评分与建议](./009-job-matching/spec.md) | 001–003, 007, 008 |
| `010-cli` | [本地 CLI、机器输出与退出码](./010-cli/spec.md) | 002–009 |
| `011-web-console` | [本地管理台](./011-web-console/spec.md) | 002–010 |
| `012-operations` | [配置、日志、健康、清理、备份恢复](./012-operations/spec.md) | 002, 003 |
| `013-resume-driven-intake` | [简历驱动的异步摄取与目标岗位筛选](./013-resume-driven-intake/spec.md) | 007, 009, 011, 012 |
| `014-ui-redesign` | [全系统 UI 重设计](./014-ui-redesign/spec.md) | 011 |
| `015-resume-ocr` | [简历图片 OCR 与画像填充](./015-resume-ocr/spec.md) | 003, 007, 008, 011, 013, 014 |
| `016-official-source-expansion` | [官网来源扩展与目录分层](./016-official-source-expansion/spec.md) | 004, 005, 006 |
| `017-three-channel-sources` | [官网实习、校招、社招三渠道矩阵](./017-three-channel-sources/spec.md) | 004, 005, 006, 016 |
| `018-logical-source-mapping` | [逻辑渠道与多物理来源映射](./018-logical-source-mapping/spec.md) | 004, 005, 006, 017 |
| `019-source-support-remediation` | [非 supported 官网渠道闭环](./019-source-support-remediation/spec.md) | 004, 005, 006, 016, 017, 018 |
| `020-interview-project-drill` | [历史：浅档项目拷打，已由 034 接替](./020-interview-project-drill/spec.md) | 003, 007, 008, 011, 012 |
| `021-interview-experience-intake` | [个人面经导入、清洗与在线填写](./021-interview-experience-intake/spec.md) | 002, 007, 011, 012, 020 |
| `022-storage-event-convergence` | [通用事件与文件实体模型收敛](./022-storage-event-convergence/spec.md) | 002, 003, 007, 008, 012, 021 |
| `023-deep-project-drill` | [历史：深档项目拷打，已由 034 接替](./023-deep-project-drill/spec.md) | 003, 007, 008, 011, 012, 020, 022 |
| `024-community-experience-research` | [外部 Agent 研究与网友面经审核闭环](./024-community-experience-research/spec.md) | 002, 003, 011, 012, 021, 022 |
| `025-resume-template-export` | [多模板简历制作与本地 PDF/HTML 导出](./025-resume-template-export/spec.md) | 002, 003, 007, 011, 014, 022 |
| `026-official-source-wave-two` | [快手、B站、滴滴、携程与米哈游官网接入](./026-official-source-wave-two/spec.md) | 004, 005, 016, 017, 018, 019 |
| `027-interactive-architecture` | [可编辑、可离线浏览的交互架构文档](./027-interactive-architecture/spec.md) | 000、011 |
| `028-recruitment-platforms` | [平台按需读取、会话借用与统一正式职位管理](./028-recruitment-platforms/spec.md) | 001, 002, 003, 004, 005, 009, 011, 012, 018 |
| `029-recruitment-mail` | [招聘邮件识别与申请进展跟踪](./029-recruitment-mail/spec.md) | 001, 002, 003, 008, 011, 012, 022 |
| `030-recruitment-calendar` | [招聘笔试、测评与面试日程](./030-recruitment-calendar/spec.md) | 011, 029 |
| `031-recruitment-progress` | [公司分组、岗位流程与多轮面试时间线](./031-recruitment-progress/spec.md) | 011, 029, 030 |
| `032-business-module-consolidation` | [recruitment、user、matching、common 四模块边界](./032-business-module-consolidation/spec.md) | 000, 001, 002, 003 |
| `033-model-usage` | [任务页模型请求用量、成本、缓存和趋势统计](./033-model-usage/spec.md) | 008, 011 |
| `034-ai-sessions-and-projects` | [通用 AI 会话、画像展开、本地项目与研究结果交付](./034-ai-sessions-and-projects/spec.md) | 003, 007, 008, 020, 023, 024, 033 |
| `035-industry-source-packages` | [编译期可组合招聘行业来源包](./035-industry-source-packages/spec.md) | 004, 007, 018, 028, 032 |
| `036-smart-auto-industry` | [智能汽车行业六家公司官网接入](./036-smart-auto-industry/spec.md) | 004, 018, 035 |
| `037-smart-manufacturing-industry` | [智能制造六家公司官网接入与全量同步](./037-smart-manufacturing-industry/spec.md) | 004, 005, 018, 035 |
| `038-extensions` | [内置扩展、启停、版本展示与共享媒体](./038-extensions/spec.md) | 011, 028, 035 |
| `039-semiconductor-industry` | [半导体行业中芯国际与长江存储官网接入](./039-semiconductor-industry/spec.md) | 005, 035, 038 |
| `040-new-energy-industry` | [新能源行业企业官网招聘接入](./040-new-energy-industry/spec.md) | 005, 035, 038 |
| `041-source-family-filter` | [官网岗位方向预筛选](./041-source-family-filter/spec.md) | 004, 013 |
| `042-industry-job-taxonomy` | [行业岗位分类](./042-industry-job-taxonomy/spec.md) | 013, 035, 041 |
| `043-industry-expansion` | [招聘行业插件扩展](./043-industry-expansion/spec.md) | 035, 038, 040, 041, 042 |
| `044-consumer-electronics` | [智能终端与智能制造企业招聘接入](./044-consumer-electronics/spec.md) | 004, 005, 035, 038, 041, 042 |
| `045-auto-manufacturing-expansion` | [智能汽车和智能制造招聘扩充](./045-auto-manufacturing-expansion/spec.md) | 035, 036, 037, 041, 042, 044 |
| `046-industry-recruitment` | [半导体、金融与通信招聘扩充](./046-industry-recruitment/spec.md) | 035, 038, 039, 041, 042, 043 |

## 首期里程碑

R1 通过 CLI 串起初始化、官网同步、简历画像、匹配、导出和备份恢复。首批十家官网逐项登记支持状态，部分同步不得误关职位，发布门槛及范围例外见 [006 官网规格](./006-first-party-sources/spec.md)。R2 在同一应用和持久化边界上提供本地 Web 管理台。后续能力与状态见各规格。
