<p align="center">
  <img src="apps/web/public/assets/brand/jobhunter-logo.png" alt="JobHunter Logo" width="112">
</p>

<h1 align="center">JobHunter</h1>

<p align="center">
  本地管理简历、企业官网职位、匹配判断与后台任务的个人求职工作台。
</p>

<p align="center">
  <img alt="Node.js 24+" src="https://img.shields.io/badge/Node.js-%3E%3D24-4E5FBB?logo=nodedotjs&logoColor=white">
  <img alt="pnpm 11+" src="https://img.shields.io/badge/pnpm-%3E%3D11.0.0-E06C5D?logo=pnpm&logoColor=white">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-4E5FBB?logo=typescript&logoColor=white">
  <img alt="Local first" src="https://img.shields.io/badge/data-local--first-596275">
</p>

<p align="center">
  <a href="docs/guide.md"><strong>上手指南</strong></a> ·
  <a href="docs/arch/overall-arch.md"><strong>总体架构</strong></a> ·
  <a href="packages/recruitment/SUPPORT_MATRIX.md"><strong>来源支持矩阵</strong></a> ·
  <a href="docs/cli.md"><strong>CLI 指南</strong></a>
</p>

https://github.com/user-attachments/assets/ca423d1b-14e9-4d0d-afb7-e1c6c7c06d7c

JobHunter 帮助个人求职者减少重复搜索和信息整理：先从简历建立结构化资料，再同步企业官网职位，最后通过筛选和可追溯的匹配依据辅助判断。系统不会替你自动投递，最终申请仍由你在企业官网完成。

> [!IMPORTANT]
> 项目默认只在本机运行，数据保存在 `var/`，Web 服务默认监听 `127.0.0.1`。不要把 `.env`、模型密钥、真实简历或运行数据提交到版本库。

## 核心能力

| 能力             | 说明                                                         |
| ---------------- | ------------------------------------------------------------ |
| 结构化个人资料   | 导入 PDF、DOCX、JPEG 或 PNG 简历，并检查、编辑解析结果       |
| 企业官网职位同步 | 从已支持的企业招聘入口采集职位，保留来源与官网详情链接       |
| 职位筛选与评分   | 按公司、类别、地点和状态筛选，并查看与个人资料相关的匹配依据 |
| 简历制作与导出   | 编辑在线简历、预览版式并生成投递文件                         |
| 面试准备         | 围绕简历项目建立准备档案，整理个人面经和公开面试资料         |
| 任务诊断         | 跟踪同步、解析和匹配任务，查看失败原因与恢复入口             |

### 能力边界

| 场景       | JobHunter 的处理方式                                             |
| ---------- | ---------------------------------------------------------------- |
| 职位来源   | 优先读取企业公开招聘入口；遇到登录、验证码或访问限制时安全停止   |
| 浏览器采集 | 使用隔离的受控浏览器读取动态页面，不复用个人登录状态             |
| 模型调用   | 仅在明确配置后用于画像、岗位理解、润色或建议，不代替用户作出决定 |
| 职位申请   | 打开企业官网详情或投递入口，由用户自行核对并提交                 |
| 本地数据   | SQLite、简历、日志和任务状态保存在配置的数据目录中               |

## 项目架构

[![JobHunter 系统架构图](docs/arch/image/jobhunter-system.svg)](docs/arch/image/README.md)

**[打开交互版与使用说明](docs/arch/image/README.md)** · [可编辑 JSON](docs/arch/image/jobhunter.architecture.json) · [求职流程图](docs/arch/image/jobhunter-flow.svg)

支持节点详情、关联追踪、缩放平移、深浅主题和 SVG 导出。在仓库根目录运行 `pnpm architecture:serve`，然后打开 [本地交互版](http://127.0.0.1:4321/)；也可以下载生成的 HTML 离线浏览。

## 快速开始

| 环境                     | 版本或建议                     | 是否必需 |
| ------------------------ | ------------------------------ | -------- |
| Node.js                  | `>=24`                         | 必需     |
| pnpm                     | `>=11.0.0`                     | 必需     |
| Edge、Chrome 或 Chromium | 动态来源采集或浏览器测试时使用 | 可选     |
| 模型服务                 | OpenAI 兼容接口或 Anthropic    | 可选     |

```shell
pnpm install
pnpm --filter @jobhunter/cli build
node apps/cli/dist/main.js init
node apps/cli/dist/main.js doctor
pnpm --filter @jobhunter/web build
pnpm --filter @jobhunter/web start
```

未配置可选模型时，`doctor` 会显示 `degraded` 并返回退出码 4；基础初始化仍已完成，可以继续启动 Web。

然后打开 [http://127.0.0.1:3210/](http://127.0.0.1:3210/)。每个数据目录只允许一个 Web/CLI 宿主。主线程调度，有界动态 Worker 线程池执行任务，线程内异步并发；关闭入口即停止任务，下次启动依检查点恢复。CLI 执行型命令默认等待目标工作流，不在后台继续执行。

Web 运行期间请在页面中操作任务；运行 CLI 前先关闭 Web。同一目录已有旧独立任务服务时，新宿主拒绝启动，请先停止旧版本服务。数据库恢复前关闭所有应用入口及其他数据库连接。

启动路径和密钥保存在工作区 `.env`。将 [config.example.toml](config.example.toml) 中需要的配置复制到 `DATA_ROOT/config.toml`（默认 `var/config.toml`），重启后生效。原有 `BASE_URL` 和 `MODEL` 分别迁移到 `[model]` 的 `baseUrl` 和 `model`，`API_KEY` 留在 `.env`。任务类型、队列和线程池由 `[worker.concurrency]`、`[worker.queues]`、`[worker.threadPool]` 分别配置；默认线程数 1～4、每线程最多 4 个活动任务、全局最多 8 个活动任务。网络与任务类型并发沿用各自配置，不随线程数放大。平台会话只在当前宿主生命周期内有效，连续多步浏览使用 Web，跨 CLI 调用需重新连接。详见 `.env.example` 和 [任务设计](specs/003-task-worker/design.md)。

日常使用上面的 `build` + `start`，编译在打开页面前完成，避免首次进入各页面时等待开发编译。Web 构建会先增量更新 workspace 依赖的 `dist/`；只重启时直接执行 `start`，修改代码后才重新构建。

修改代码时使用 `pnpm --filter @jobhunter/web dev`，直接读取 workspace 源码并热更新，无需预先构建全仓。开发服务在后台预编译主菜单、页签和常用详情入口，其余路由按需编译。保留 `.next` 缓存可复用上次编译结果。需要持续类型反馈时，在另一个终端运行 `pnpm typecheck:watch`（或 `pnpm --filter @jobhunter/web dev:typecheck`）；提交前仍执行一次 `pnpm typecheck`。切换运行模式前先关闭原宿主。

不同系统的配置命令、模型接入、浏览器选择和首次使用流程见 **[完整上手指南](docs/guide.md)**。

## 文档导航

视觉规范见 [设计规范](docs/arch/ui/DESIGN.md)，跨页面交互规则见 [UX 契约](docs/arch/ui/UX-CONTRACT.md)，设计验收记录统一存放在 `docs/reports/`。临时审计输出放入 `var/audits/`，不提交版本库。

| 文档                                                       | 内容                             |
| ---------------------------------------------------------- | -------------------------------- |
| [完整上手指南](docs/guide.md)                              | 安装、初始化、首次使用和常见问题 |
| [CLI 指南](docs/cli.md)                                    | 命令参数、JSON 输出、备份和恢复  |
| [总体架构](docs/arch/overall-arch.md)                      | 进程职责、模块边界和数据流       |
| [功能规格索引](specs/README.md)                            | 当前能力、依赖关系和实现状态     |
| [招聘来源支持矩阵](packages/recruitment/SUPPORT_MATRIX.md) | 各企业来源的覆盖范围与限制       |

## 清理本地生成文件

先停止 Web、CLI 任务和浏览器测试进程，再执行：

- `pnpm clean:cache`：删除 Next.js 缓存、浏览器测试构建目录、测试及覆盖率报告；保留 `.next` 中的非缓存编译产物、各包 `dist` 和 TypeScript 增量信息。
- `pnpm clean`：额外删除 Web 的 `.next`、各包 `dist` 和 `tsconfig.tsbuildinfo`，用于完全重新构建。

两者均保留 `node_modules` 和 `var`。清理缓存后首次编译可能变慢；完整清理后生产启动前需执行 `pnpm build` 和 `pnpm --filter @jobhunter/web build`。开发模式通过源码入口运行，无需预先重建 workspace。这两个命令不会自动停止服务，不应在构建或测试运行中执行。

<details>
<summary><strong>开发者验证命令</strong></summary>

```shell
pnpm format:check
pnpm typecheck
pnpm test
pnpm docs:check
```

需要执行仓库常规检查集合时运行 `pnpm check`。

</details>
