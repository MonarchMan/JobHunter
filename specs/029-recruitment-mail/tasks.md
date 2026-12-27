# 029 招聘邮件识别与申请进展跟踪任务

> 状态：In Progress

- [x] **MAIL-T001** 定义招聘模块内的邮箱连接器、增量轮询、申请事件与凭据边界。（MAIL-001、MAIL-002、MAIL-003、MAIL-004、MAIL-007、MAIL-010、MAIL-012、MAIL-017、MAIL-018、MAIL-Q01、MAIL-Q02、MAIL-Q04、MAIL-Q05）
- [x] **MAIL-T002** 在 recruitment 内分离邮件契约、连接器实现和公开入口。（MAIL-Q01、MAIL-Q02）
- [x] **MAIL-T003** 在领域层实现招聘邮件分类结果、申请事件、申请状态、时间值对象和状态投影，并以纯单元测试覆盖规则分类、Offer 意向以及首版无人工更正边界。（MAIL-008、MAIL-009、MAIL-013、MAIL-014、MAIL-Q02、MAIL-Q08）
- [x] **MAIL-T004** 实现 `mail_message_refs`、`job_applications`、`application_events` 三张表的迁移、Drizzle Schema、Repository、来源邮件引用、申请事件幂等和删除影响查询。（MAIL-005、MAIL-007、MAIL-012、MAIL-013、MAIL-014、MAIL-018、MAIL-Q08、MAIL-Q09）
- [x] **MAIL-T005** 实现提供商无关的授权、发现、增量读取和连接器契约测试。（MAIL-001、MAIL-004、MAIL-005、MAIL-006、MAIL-Q01、MAIL-Q03、MAIL-Q06）
- [ ] **MAIL-T006** 验证 Gmail 授权、只读增量同步、历史游标过期与重复消息。（MAIL-001、MAIL-002、MAIL-003、MAIL-004、MAIL-005、MAIL-018、MAIL-Q03、MAIL-Q06、MAIL-Q09）
- [ ] **MAIL-T007** 验证 Graph 文件夹增量、稳定身份、分页与限流。（MAIL-001、MAIL-002、MAIL-003、MAIL-004、MAIL-005、MAIL-018、MAIL-Q03、MAIL-Q06、MAIL-Q09）
- [ ] **MAIL-T008** 验证通用 IMAP 的 TLS、只读获取、UID 有效性与断线恢复。（MAIL-001、MAIL-002、MAIL-003、MAIL-004、MAIL-005、MAIL-018、MAIL-Q03、MAIL-Q06、MAIL-Q09）
- [ ] **MAIL-T009** 核对本地邮箱配置、游标原子更新、有界回溯与每邮箱计划。（MAIL-001、MAIL-002、MAIL-003、MAIL-004、MAIL-005、MAIL-017、MAIL-Q06、MAIL-Q08、MAIL-Q09）
- [x] **MAIL-T010** 实现有界 MIME/HTML 正文清洗、远程资源阻断、全部附件忽略、引用历史分离和高召回候选粗筛，确保无关邮件正文不落库且附件不发送给模型。（MAIL-006、MAIL-007、MAIL-008、MAIL-016、MAIL-Q03、MAIL-Q04、MAIL-Q05、MAIL-Q07）
- [x] **MAIL-T011** 实现版本化确定性招聘候选筛选，覆盖中英文申请确认、笔试、面试、改期、取消、拒绝、流程结束、Offer，以及宣讲营销、岗位推广、问卷、验证码和普通招聘资讯等稳定负例；未知模板保守放行。（MAIL-008、MAIL-010、MAIL-011、MAIL-Q03、MAIL-Q07）
- [x] **MAIL-T012** 实现无工具 `recruitment-mail.classify@v1` Agent、模型显式开关、业务输出校验、脱敏运行记录和评测；模型关闭时降级待确认，调用失败则保留失败引用并交由任务重试。（MAIL-009、MAIL-010、MAIL-011、MAIL-Q03、MAIL-Q04、MAIL-Q05、MAIL-Q07）
- [ ] **MAIL-T013** 验证待确认邮件重读、确认或忽略、申请歧义选择、事件幂等和乱序投影。（MAIL-011、MAIL-012、MAIL-013、MAIL-014、MAIL-017、MAIL-Q08）
- [ ] **MAIL-T014** 验收邮箱设置、同步、待确认、申请时间线与安全外链。（MAIL-001、MAIL-009、MAIL-011、MAIL-012、MAIL-014、MAIL-015、MAIL-016）
- [x] **MAIL-T014A** 增加 Web 邮箱配置最小闭环：从设置页管理 IMAP/QQ 连接，非敏感配置按原子 JSON 文件保存，凭据交由独立凭据端口保存；邮箱配置文件路径支持 `MAILBOX_CONFIG_PATH` 覆盖。（MAIL-001、MAIL-002、MAIL-015、MAIL-Q03、MAIL-Q04、MAIL-Q09）
- [x] **MAIL-T014B** 在设置页“+”菜单中选择 Gmail 或 Microsoft 365 / Outlook 后打开授权窗口，回调后更新原页邮箱列表，保留设置草稿。选择 IMAP 时展开表单。OAuth 使用 state、PKCE、HttpOnly Cookie 和凭据端口。（MAIL-001、MAIL-002、MAIL-015、MAIL-015A、MAIL-Q03、MAIL-Q04）
- [x] **MAIL-T014C** 为 IMAP 授权码提供受控临时查看与隐藏操作，验证窄屏编辑和 OAuth 令牌隔离。（MAIL-002、MAIL-015、MAIL-Q04）
- [x] **MAIL-T014D** 按 ADR-0056 将邮箱凭据迁移为跨平台 AES-256-GCM 加密文件，支持独立密钥文件或环境主密钥、原子写入、删除、重启解密和 Windows 旧凭据一次性迁移；普通应用备份排除密文与密钥。（MAIL-002、MAIL-018、MAIL-Q04、MAIL-Q09）
- [ ] **MAIL-T015** 实现断开、撤销凭据、暂停计划、配置/运行状态清理、派生数据删除和 `mail.retention@v1`，更新备份、恢复、doctor、日志脱敏和任务诊断。（MAIL-002、MAIL-004、MAIL-007、MAIL-018、MAIL-Q04、MAIL-Q09）
- [ ] **MAIL-T016** 补齐三类连接器的脱敏夹具、隔离账号验证和端到端回归。（MAIL-001、MAIL-003、MAIL-004、MAIL-005、MAIL-006、MAIL-008、MAIL-010、MAIL-011、MAIL-015、MAIL-016、MAIL-017、MAIL-Q01、MAIL-Q03、MAIL-Q05、MAIL-Q06、MAIL-Q07、MAIL-Q08、MAIL-Q09）
- [x] **MAIL-T017** 将自动邮箱增量扫描改为每日 03:00（`Asia/Shanghai`）运行，并合并发现与同步阶段为单个 `mailbox.sync@v1` 批次任务，更新既有计划键以停用旧五分钟调度。（MAIL-017）
- [ ] **MAIL-T018** 核对每邮箱两阶段同步、页检查点和旧逐封分类任务的迁移取消。（MAIL-017、MAIL-012、MAIL-Q08）
- [x] **MAIL-T019** 隔离找不到的单封邮件并保留引用，验证后续邮件和页检查点不受阻，以及 Web 可原地重试邮箱任务。（MAIL-017）
- [x] **MAIL-T020** IMAP 原 UID 不存在时按邮件身份恢复正文读取，验证精确匹配、无匹配和附件隔离。（MAIL-017）
- [x] **MAIL-T021** 将找不到的邮件引用标记为忽略，并排除垃圾邮件和已删除邮件的跨文件夹恢复。（MAIL-017）
- [x] **MAIL-T022** 增加邮件 AI 显式开关和每邮箱同步频率、时间设置，验证默认计划、即时对账与模型保护。（MAIL-010、MAIL-017）
- [x] **MAIL-T023** 实现 Gmail 和 Microsoft Graph 按需续期，验证临期刷新、并发合并、凭据轮换、401 单次重试及网络与授权错误分类。（MAIL-002、MAIL-002A、MAIL-Q06）
- [x] **MAIL-T024** 按邮箱键从加密凭据解析展示地址，验证令牌刷新、旧连接回退与配置、日志脱敏。（MAIL-002、MAIL-002A）
- [x] **MAIL-T025** 从已连接邮箱读取可选目录，验证收件箱、排除项、多选标识与同步范围。（MAIL-003）
- [x] **MAIL-T026** 接入 Gmail 个人模式申请引导和 Web 客户端 JSON 导入，验证已有配置优先、输入校验、授权取消、加密保存与后台续期。（MAIL-002、MAIL-002A、MAIL-015A、MAIL-015B）
- [x] **MAIL-T027** 验证每个邮箱独立选定执行星期、每日切换和未指定星期的计划。（MAIL-017）
