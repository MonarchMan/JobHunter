# 012 配置、可观测性与运维任务

> 状态：Implemented

- [x] 按账本、脱敏、查询与关联、保留与展示四批回归。（OPS-018、OPS-020、OPS-021）

- [x] **OPS-T001** 定义 BootstrapConfig/AppConfig 环境解析、无项目前缀的环境变量映射、优先级和 SecretString。（OPS-001、OPS-Q02）
- [x] **OPS-T002** 实现 SafeLogger、Pino sink、字段级 redactor 和日志泄漏测试。（OPS-003、OPS-004、OPS-Q01）
- [x] **OPS-T003** 实现离线 doctor、required/degraded 结果和版本诊断。（OPS-002、OPS-005、OPS-006、OPS-010）
- [x] **OPS-T004** 实现显式 online 来源 health check，证明不做完整同步或模型调用。（OPS-Q04）
- [x] **OPS-T005** 实现 SQLite 快照驱动的备份 create/list/verify 与引用文件清单哈希。（OPS-007）
- [x] **OPS-T006** 实现 restore 独占连接 preflight、OperationPlan、confirmationToken、临时恢复和旧目录回滚。（OPS-007、OPS-Q03）
- [x] **OPS-T007** 实现 cleanup 策略、24 小时安全窗口、孤立文件检测、dry-run 和路径边界。（OPS-008、OPS-Q03）
- [x] **OPS-T008** 实现敏感数据删除影响计划和审计事件。（OPS-009）
- [x] **OPS-T009** 添加 Windows 路径、篡改备份、日志秘密和配置优先级端到端测试。（OPS-Q01、OPS-Q02、OPS-Q03、OPS-Q04）
- [x] **OPS-T010** 统一 CLI、Web 与 Worker 的工作区 `.env` 和本地配置加载入口，并覆盖启动目录无关性与环境覆盖优先级。（OPS-001、OPS-011、OPS-Q02）
- [x] **OPS-T011** 实现 SQLite 阈值检查、跨进程写保护、子进程维护、备份保留及诊断摘要，并覆盖跳过、故障恢复和数据完整性。（OPS-012、OPS-013、OPS-014、OPS-015）
- [x] **OPS-T012** 在业务任务活动期间延期全部日常维护检查，并统一 Worker 对锁忙和维护写保护的恢复语义。（OPS-016）
- [x] **OPS-T013** 拆分启动凭据与数据目录 TOML，验证目录切换、字段继承、严格校验、Web 回写和本机迁移。（OPS-001、OPS-011）
- [x] **OPS-T014** 第一批：有界脱敏与错误诊断、不可抛错输出、单宿主文件所有权、线程通道及关闭测试。（OPS-017、OPS-018）
- [x] **OPS-T015** 第二批：独立控制台配置、可读格式（秒级 UTC 时间、英文级别和事件标识、统一分隔符）、任务/Agent/请求关联、浏览器调试迁移、告警聚合。（OPS-019、OPS-020）
- [x] **OPS-T016** 第三批：只读日志时间线、CLI 筛选与 JSON 导出、扫描边界和集成回归。（OPS-021）
- [x] **OPS-T017** 运行格式、类型、边界、单元/集成/CLI 回归并更新验收状态。（OPS-017、OPS-018、OPS-019、OPS-020、OPS-021）
- [x] **OPS-T018** 修复数据库、模型、账本和 Agent 工具异常链，补齐聚合错误与超大日志保留回归。（OPS-018）
- [x] **OPS-T019** 消除日志动态备份路径引起的全项目构建扫描，验证缺失备份、保留数量及轮转失败传播。（OPS-018）
- [x] **OPS-T020** 修复复审发现的工具重试、JSON 凭据、解析摘要和模型双故障问题，补定向及真实 Worker 回归。（OPS-018）
- [x] **OPS-T021** 将全部测试纳入严格类型检查，修复重命名相关模块解析与过期夹具类型错误，完成类型、依赖和自动化测试验收。（OPS-Q01、OPS-018）
- [x] **OPS-T022** 验证重叠实现中的模型、工具和账本异常链，以及 Agent/请求关联和研究浏览器失败诊断。（OPS-018、OPS-020）
- [x] **OPS-T023** 将维护占用检查的 SQLite 锁忙映射为 `database_busy` 跳过摘要，验证告警日志、检查时钟不变与业务调度不受影响。（OPS-016）
