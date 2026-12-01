# 000 工程基础任务

> 状态：Implemented
> 显式覆盖：ENG-001, ENG-002, ENG-003, ENG-004, ENG-005, ENG-006, ENG-007, ENG-008, ENG-009, ENG-010, ENG-011, ENG-Q01, ENG-Q02, ENG-Q03, ENG-Q04, ENG-Q05

- [x] **ENG-T001** 创建根 package、pnpm workspace、Node 版本声明和锁文件。（ENG-001）
- [x] **ENG-T002** 创建严格 TypeScript 基础配置、包模板和 project references。（ENG-002,008）
- [x] **ENG-T003** 配置 ESLint、Prettier、Vitest 和统一根命令。（ENG-003, ENG-Q02）
- [x] **ENG-T004** 配置 dependency-cruiser 的公开入口和分层规则，并添加故意违规 fixture 测试。（ENG-004）
- [x] **ENG-T005** 建立单元/集成/E2E/online smoke 分层与 testkit 临时目录。（ENG-005,006, ENG-Q03）
- [x] **ENG-T006** 创建 `.gitignore`、唯一运行配置模板 `.env.example`，并运行秘密扫描。（ENG-007）
- [x] **ENG-T007** 实现 `scripts/check-docs.mjs` 和坏链接/重复 ID/缺文件测试。（ENG-009）
- [x] **ENG-T008** 在 Windows PowerShell 与 POSIX 环境验证所有根命令不依赖 shell 串联。（ENG-Q01）
- [x] **ENG-T009** 为内部包增加 development 源码导出，移除 Web 开发前的全仓构建，并提供独立增量类型检查及源码解析回归测试。（ENG-010, ENG-Q04）
- [x] **ENG-T010** 拆分 application、db、sources、mail-connectors 与 resume 的职责公开入口，迁移 Web 生产代码并增加轻量模块图回归门禁。（ENG-011, ENG-Q05）
