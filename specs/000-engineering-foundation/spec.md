# 000 工程基础规格

> 状态：Implemented
> 依赖：无

## 目标

建立可重复的 TypeScript workspace、包边界、统一质量命令和测试基础，使后续功能从第一项任务开始就能被构建和验证。

## 功能需求

- **ENG-001**：仓库必须声明 Node.js >=24、pnpm >=11.0.0、pnpm workspace 和锁文件；安装不执行额外的 Node 版本阻断脚本，低于最低 Node 版本时由 doctor 报告不受支持。
- **ENG-002**：所有包必须继承严格 TypeScript 基础配置，启用 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes` 和一致模块解析。
- **ENG-003**：根命令必须提供 format、lint、typecheck、test、test:integration、test:e2e、build 和 docs:check。
  - `clean:cache` 清理 Next.js 缓存、浏览器测试构建目录及测试报告，保留 `.next` 非缓存产物、`dist` 和 TypeScript 增量信息；`clean` 额外清理这些编译产物。两者均保留依赖和本地数据，不穿越目录链接；执行前须停止 Web 和测试进程。
  - 浏览器夹具和 Web 宿主生命周期测试退出时自动清理本轮 Next.js 构建目录。测试进程被强制终止后的残留可通过 `clean:cache` 清理。
- **ENG-004**：包只能从其他包公开入口导入；领域包不得依赖应用层或基础设施包，自动边界检查必须阻止违规。
- **ENG-005**：测试必须区分无外部依赖单元测试、真实临时 SQLite 集成测试、显式在线 Smoke 和 Web E2E。
- **ENG-006**：默认 test/build 不得访问互联网、调用付费模型或写入真实 `var/`。
- **ENG-007**：仓库必须提供唯一运行配置模板 `.env.example`，但不得包含秘密；`var/`、备份、简历、数据库和评测输出默认忽略。
- **ENG-008**：构建产物必须写入各包 `dist/`，可从干净 checkout 通过单一命令重建。
- **ENG-009**：文档检查必须验证规格三件套、状态、相对链接、重复需求 ID 和 `git diff --check` 等价规则。
- **ENG-010**：开发入口必须直接加载 workspace 源码，不得在启动 Web 及其公共任务运行时前同步执行全仓 `tsc -b`；正式构建仍必须从干净 checkout 生成并使用各包 `dist/`，开发类型检查必须提供独立的增量 watch 命令。
- **ENG-011**：内部包必须按消费者职责提供细粒度公开子路径；Web 页面、路由和装配代码不得仅为少量类型、静态目录或元信息而导入聚合全部运行时实现的粗粒度 barrel。

## 质量需求

- **ENG-Q01**：基础命令必须可在 Windows PowerShell 和常见 POSIX shell 运行，不依赖 shell 专属串联语法。
- **ENG-Q02**：工具配置集中维护，包级覆盖必须有注释说明原因。
- **ENG-Q03**：普通测试使用固定时钟、随机种子和临时目录，不产生顺序依赖。
- **ENG-Q04**：源码开发模式必须复用标准 package exports 条件并保留调用方已有的 Node 启动参数，不得依赖 POSIX 专属环境变量语法或已存在的 `dist/`。
- **ENG-Q05**：细粒度公开子路径必须同时支持 development 源码条件和 production 构建产物，并由回归测试证明轻量入口不会加载来源适配器、邮箱协议运行时或简历 OCR/PDF 解析实现。

## 验收场景

1. 干净 checkout 安装后执行统一质量命令全部通过。（ENG-001..003,008）
2. 在 domain 添加对 db 的导入，边界检查失败并指出规则。（ENG-004）
3. 普通 test 在无网络、无模型 Key 时通过且不创建工作区 `var/`。（ENG-005,006）
4. `.env.example` 经秘密扫描无真实值，数据库/简历文件无法被默认 git add。（ENG-007）
5. 删除任一规格 tasks.md 或制造坏相对链接，docs:check 失败。（ENG-009）
6. 不预构建 workspace 包时启动 Web 开发入口，页面和公共任务运行时均从 `src/` 解析内部包；开发启动不触发根 `build`，独立 `typecheck:watch` 可持续报告类型错误，生产导入仍解析到 `dist/`。（ENG-010, ENG-Q04）
7. 分别导入来源目录数据、邮箱连接器元信息和简历媒体类型子路径，解析结果只包含对应轻量模块；Web 生产代码不再引用 application/db/sources/mail-connectors 的粗粒度 Web 或根 barrel。（ENG-011, ENG-Q05）

## 未解决问题

无。
