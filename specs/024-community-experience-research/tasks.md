# 024 外部 Agent 网友面经研究任务

> 状态：Implemented

- [x] **COMM-T001** 实现 Research Brief/Bundle Schema、冻结 Prompt/JSON Schema、URL/引用校验与确定性去重。（COMM-001、COMM-002、COMM-006、COMM-007）
- [x] **COMM-T002** 以任务承载研究请求，迁移候选审核关联与共享文件实体。（COMM-008、COMM-012、COMM-013、COMM-Q01）
- [x] **COMM-T003** 实现研究请求、人工 Bundle 导入、候选审核和网友面经查询应用用例。（COMM-005、COMM-008、COMM-009、COMM-010）
- [x] **COMM-T004** 接入本机执行器、超时取消、脱敏诊断与伪执行器测试。（COMM-003、COMM-004、COMM-Q03、COMM-Q04）
- [x] **COMM-T005** 实现 Web 创建、导出、执行、导包、审核、状态、筛选和网友面经页面，补浏览器完整闭环。（COMM-011、COMM-014、COMM-Q05）
- [x] **COMM-T006** 验证冻结输入、交付、人工审核、失败及取消的端到端流程。（COMM-002、COMM-005、COMM-009、COMM-012、COMM-Q04）
- [x] **COMM-T007** 核对冻结的研究说明、输出 Schema 与执行器能力，拒绝不兼容输入。（COMM-002、COMM-003、COMM-004）
- [x] **COMM-T008** 为配置模型实现 Worker 匿名采集、固定查询计划、来源质量门槛和有界轨迹。（COMM-004、COMM-015、COMM-016、COMM-Q02、COMM-Q06）
- [x] **COMM-T009** 在浏览器回收后向配置模型提供临时证据，校验来源并在超时或取消时回收资源。（COMM-003、COMM-004、COMM-016、COMM-Q03）
- [x] **COMM-T010** 验证输入与来源校验、工具权限、无凭据环境、异常退出及候选待审核状态。（COMM-006、COMM-008、COMM-Q02、COMM-Q03、COMM-Q04、COMM-Q06）
- [x] **COMM-T011** 扩展冻结 QueryPlan：规范化 `allowedDomains`，按稳定的域名 × 岗位顺序生成 `site:<domain>` 优先组；Worker 先耗尽优先组合格候选，来源目标未满足时才搜索通用组。（COMM-015、COMM-017、COMM-Q07）
- [x] **COMM-T012** 实现 `source-identity@v1`，折叠 fragment、默认端口及有界的全局/牛客详情跟踪参数变体，同时保留 EvidencePack、trace 与 Bundle 的实际最终 URL；补不同内容主键与分页不得误合并的回归测试。（COMM-016、COMM-018、COMM-Q07）
- [x] **COMM-T013** 在 EvidencePack 前增加 `interview-page-quality@v1` 和有界拒绝分类/计数，覆盖登录/验证码/空壳、评论列表、最小正文、低问题密度及无问号编号技术题正样本。（COMM-015、COMM-019、COMM-Q07）
- [x] **COMM-T014** 验证指定域名下两个目标方向各至少两个独立高质量页面，产出待审核候选。（COMM-008、COMM-020、COMM-Q04、COMM-Q05、COMM-Q06）
- [x] **COMM-T015** 验证公网目标约束、透明转译配置、域名解析失败、取消与预算边界。（COMM-015、COMM-021、COMM-Q08）
- [x] **COMM-T016** 升级研究 Prompt/Bundle 契约，移除证据摘录的输出、数据库字段和页面展示；浏览器执行器仅在内存中使用临时正文校验问题，并保留原始来源链接供用户核对。（COMM-002、COMM-006、COMM-008、COMM-016）
- [x] **COMM-T017** 提供配置模型（Worker 统一采集，默认）、Codex CLI（自行联网）和 Claude Code（自行联网）三种模式；覆盖执行器契约、CLI 网页工具白名单、Schema 修复、配置模型逐字回溯、Web 选择器与破坏性任务契约测试。（COMM-003、COMM-004、COMM-015）
- [x] **COMM-T018** 区分全部渠道失败、正常空结果和取消，并验证浏览器工具诊断脱敏。（OPS-018）
- [x] **COMM-T019** 验证直接交付、缺口补搜、两轮共享预算、去重与逐字核验，以及无新增证据时的部分结果交付。（COMM-022、COMM-Q06）
- [x] 验证导入后的问题和答案保留正文标点，宽度与空白差异只参与指纹去重。（COMM-007、COMM-016）
- [x] 验证配置模型只接收当前轮次的文章、简报与去重所需题干，系统能还原完整来源并保留首轮成果。（COMM-004、COMM-022）
- [x] 验证新建表单默认每篇 50 题、模型与交付契约接受 50 题，并覆盖导入超限和旧简报较低上限。（COMM-001、COMM-002、COMM-006）
- [x] 验证引文仅空白变化时的原文还原、实质改写拒收，并按编号对照真实面经复测提取覆盖。（COMM-007、COMM-016）
- [x] 核对混排来源、简短技术题和标签，验证正文加载失败不会使用推荐区。（COMM-007、COMM-016）
