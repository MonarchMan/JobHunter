# 001 核心领域模型任务

> 状态：Implemented

- [x] **DOM-T001** 在所属模块建立纯领域入口，验证依赖图排除基础设施。（DOM-Q01）
- [x] **DOM-T002** 实现 branded ID、Clock、IdGenerator、UtcInstant、ContentHash 和领域错误；添加单元测试。（DOM-001、DOM-009、DOM-010）
- [x] **DOM-T003** 实现 NormalizedJob Schema、规范序列化和哈希；添加等价输入属性测试。（DOM-002、DOM-Q03）
- [x] **DOM-T004** 处理当前职位内容替换、观察关联与状态迁移。（DOM-002、DOM-004）
- [x] **DOM-T005** 实现职位状态机和完整性门控，表驱动覆盖 active/stale/closed 全部转换。（DOM-003、DOM-005、DOM-006）
- [x] **DOM-T006** 实现画像 Schema、候选字段合并与版本基线校验。（DOM-007）
- [x] **DOM-T007** 验证画像候选确认与匹配输入的稳定身份。（DOM-008）
- [x] **DOM-T008** 提供确定性测试工厂，验证领域规则可独立运行。（DOM-Q02）
