# JobHunter 上手指南

JobHunter 是一个运行在本机的个人求职工作台。它把简历、企业官网职位、匹配结果和后台任务放在同一个界面里，让你不用在招聘网站、表格和零散笔记之间来回切换。

如果你第一次接触这个项目，建议先完成最小配置并打开 Web 工作台。模型服务和受控浏览器都可以稍后再配置，不会妨碍你了解主要界面。

## 1. 你可以用它做什么

一条典型的使用路径是：

1. 导入简历，检查系统整理出的结构化个人资料。
2. 确认目标岗位后，从已支持的企业官网同步职位。
3. 在职位列表中按公司、地点和类别筛选，并查看匹配依据。
4. 从任务页面了解同步、解析或匹配是否完成，以及失败后如何恢复。

所有个人数据默认保存在项目根目录的 `var/` 中，Web 服务默认只监听本机地址 `127.0.0.1`。

### 招聘平台职位

单次获取的批数由 `PLATFORM_BATCHES_PER_RUN` 配置，默认 10 批，范围 1～20。到达末页会提前结束，取消或失败时保留已入库职位。修改配置后重启 Worker 生效。

四个平台正常采集的固定间隔统一在项目根目录 `.env` 配置。`PLATFORM_REQUEST_INTERVAL_MS` 是未单独配置平台的回退值（默认 **0 毫秒**）；`PLATFORM_REQUEST_INTERVAL_MS_BOSS`、`_ZHILIAN`、`_51JOB`、`_LIEPIN` 分别覆盖对应平台，范围均为 0～60000 毫秒。修改后执行 `node apps/cli/dist/main.js task service restart`，再重启 Web。各连接独立计时；这不启用并发，也不取消网络退避、服务端 Retry-After、安全恢复检查或前程无忧等待新模板。BOSS 浏览器模式仅约束 Worker 主动点击／加载动作，不能限制官网自主产生的网络请求。

在“来源”页打开“招聘平台来源”，再选择 BOSS、智联、前程无忧或猎聘。在日常使用的 Chrome 登录平台并启用远程调试；确认借用最小登录上下文后点击“获取职位”。Worker 使用默认第一份个人资料中填写的具体意向岗位，按配置连续采集多批，每批逐词读取、去重并补齐详情入库；不额外搜索职位大类或细分岗位。每个词使用同一默认 Chrome 配置下的独立后台页，共享登录态，不接管用户页面；后续获取复用各词连接。修改资料后使用“按当前资料重新连接”。不需要选择标签页或填写其 ID；首次逐词初始化可能各需 Chrome 授权，尚未合并为跨词一次授权。断开只关闭 Worker 创建的页；意外断线遗留的专用页可手动关闭。

BOSS 通过浏览器正常搜索和点击详情取得 JSON；智联从主站首页自然请求取得认证，列表和详情使用独立 HTTP，不需要手动搜索；前程无忧专用搜索页提供自然签名模板，每批在专用页正常翻页，职位仍由 HTTP 读取；猎聘默认在专用搜索页翻页并在独立详情页读取正文。CLI `connect` 默认同样使用资料，`--keyword` 可显式调试单个词；智联调试可加 `--city`。旧推荐／校园和 BOSS HTTP 仅保留显式调试路径，不充当关键词搜索。不会自动刷新或抓取所有页；职位页的筛选仅作用于本地库。四平台的两词真实整批验收尚未全部完成，具体状态见 `specs/028-recruitment-platforms/tasks.md`。

默认发现当前系统的 Chrome 标准配置位置。不使用标准位置时，可为 Worker 设置 `JOBHUNTER_CHROME_PORT_FILE`，值为 `DevToolsActivePort` 的绝对路径，或使用折叠的“高级连接设置”。不读取磁盘 Cookie 数据库。Worker 重启后需重新连接并按 Chrome 提示授权；更新此功能后须重启中央任务服务和 Web 加载新命令。

## 2. 十分钟启动

### 2.1 准备环境

| 环境                     | 版本或建议                               | 是否必需 | 用途                                                       |
| ------------------------ | ---------------------------------------- | -------- | ---------------------------------------------------------- |
| Node.js                  | `>=24`                                   | 必需     | 运行 CLI、Web 和项目脚本                                   |
| pnpm                     | `>=11.0.0`                               | 必需     | 安装依赖并执行 workspace 命令                              |
| Microsoft Edge 或 Chrome | 使用仍受支持的稳定版本，可自动探测       | 可选     | 采集需要真实浏览器的动态招聘来源                           |
| Playwright Chromium      | 使用项目当前 Playwright 版本对应的浏览器 | 可选     | 没有可用系统浏览器时作为采集运行时，也用于浏览器自动化测试 |

Edge、Chrome 和 Playwright Chromium 不需要全部安装。只浏览已有数据或使用普通 HTTP 来源时，可以暂不准备浏览器；需要动态页面采集或浏览器测试时，至少保证其中一种可用。

先确认 Node.js 和 pnpm 版本：

```shell
node --version
pnpm --version
```

### 2.2 安装与配置

在项目根目录执行：

macOS / Linux：

```bash
pnpm install
cp .env.example .env
```

Windows PowerShell：

```powershell
pnpm install
Copy-Item .env.example .env
```

刚开始使用时不必填写模型密钥。默认配置已经把数据目录指向 `./var`，该目录不会提交到 Git。

### 2.3 初始化工作区

```shell
pnpm --filter @jobhunter/cli build
node apps/cli/dist/main.js init
node apps/cli/dist/main.js doctor
```

`init` 可以重复运行，不会反复创建相同数据。`doctor` 会检查数据目录、数据库和关键配置；如果它给出错误，先根据提示修复，再启动 Web。

### 2.4 打开工作台

```shell
pnpm --filter @jobhunter/web build
pnpm --filter @jobhunter/web start
```

浏览器访问 [http://127.0.0.1:3210/](http://127.0.0.1:3210/)。Web 宿主持有任务调度器和 Worker 线程，关闭入口即停止页面与任务执行。同一数据目录不能同时运行 Web 和 CLI；切换模式前先在原终端按 Ctrl+C 关闭宿主。

日常使用采用上面的生产入口：Web 构建先增量生成 workspace 依赖的 `dist/`，再预编译页面，首次点击不再承担开发编译。只重启时直接运行 `start`；代码更新后重新执行 `build`。

修改代码时改用 `pnpm --filter @jobhunter/web dev`，直接读取源码并热更新，无需预先构建全仓。开发模式仍需按需编译页面；保留 `.next` 缓存，不要在每次启动前清理。持续类型检查可在独立终端运行 `pnpm typecheck:watch` 或 `pnpm --filter @jobhunter/web dev:typecheck`。

如果 3210 端口已被占用，可以临时换一个端口：

macOS / Linux：

```bash
PORT=3211 pnpm --filter @jobhunter/web dev
```

Windows PowerShell：

```powershell
$env:PORT='3211'
pnpm --filter @jobhunter/web dev
```

## 3. 完成第一次求职流程

### 3.1 建立个人资料

进入“个人资料”，导入 PDF、DOCX、JPEG 或 PNG 简历。导入会立即创建后台任务；解析完成后，逐项检查基本信息、教育经历、工作经历、项目、专业技能等内容，再确认目标岗位。

“职位类别”使用两级下拉：先选大类，再选对应细分岗位或“不限”；如果官网来源同步按钮不可用，请先确认类别。新增的“意向岗位”输入框独立填写具体职位名称，多个岗位用逗号分隔，仅供招聘平台逐词搜索，不会覆盖职位类别或细分岗位。

### 3.2 同步招聘来源

进入“来源”，先选择一家已启用的公司进行同步。同步是异步任务，页面不需要一直停留在加载状态；可以前往“任务”查看进度。

部分企业官网使用动态页面，需要受控浏览器才能读取。遇到登录、验证码或访问限制时，JobHunter 会停止本次采集并保留已有数据，不会尝试绕过网站限制。

### 3.3 筛选和判断职位

进入“职位”，可以按关键词、公司、招聘类别、职位类别、地点和状态缩小范围。职位标题会打开企业官网详情页；评分结果用于辅助判断，不替代你对岗位要求和申请条件的确认。

### 3.4 查看任务状态

简历解析、来源同步和匹配都由 Worker 执行。“任务”页面会显示等待、运行、完成或失败状态。失败时先阅读页面提供的恢复建议；浏览器或来源底层错误的脱敏详情会记录在 `var/logs/jobhunter.log`。

## 4. 按需启用模型能力

只有简历画像、岗位理解、润色或匹配建议等模型任务需要模型服务。编辑 `.env`，填写统一模型配置：

```dotenv
BASE_URL=https://your-model-endpoint/v1
API_KEY=your-api-key
MODEL=your-model-name
```

`BASE_URL` 留空时默认使用 OpenAI 官方地址 `https://api.openai.com/v1`。主机名标签或路径段包含独立的 `anthropic` 时，系统自动使用 Anthropic Messages API；其他地址使用 OpenAI 兼容接口。例如：

```dotenv
BASE_URL=https://api.anthropic.com
API_KEY=your-api-key
MODEL=your-claude-model
```

Anthropic 通用代理的地址应保留独立的 `anthropic` 主机标签或路径段，例如 `https://gateway.example.com/anthropic`，否则无法仅根据 URL 区分协议。修改配置后重启 Web，使 页面与任务运行时使用同一份环境变量。

不要把 `.env`、密钥、简历或 `var/` 中的运行数据提交到版本库。

## 5. 浏览器来源无法运行时

JobHunter 会自动探测 Windows 和 macOS 常见位置中的 Edge 或 Chrome。Linux 默认使用 Playwright Chromium；其他平台在没有可用系统浏览器时也可以安装它：

```shell
pnpm --filter @jobhunter/web exec playwright install chromium
```

浏览器安装在非标准位置时，在 `.env` 中指定：

```dotenv
BROWSER_EXECUTABLE=/absolute/path/to/browser
```

仍然无法启动时，依次检查：

1. `node apps/cli/dist/main.js doctor` 是否通过。
2. 指定路径是否指向真实的浏览器可执行文件。
3. `var/logs/jobhunter.log` 中是否存在经过脱敏的启动错误。
4. 官网是否要求登录、验证码或暂时限制访问。

## 6. 需要命令行时

Web 工作台适合日常使用；CLI 更适合诊断、脚本和批量导出。常见入口如下：

```shell
# 查看完整帮助
node apps/cli/dist/main.js --help

# 查看来源和任务
node apps/cli/dist/main.js source list
node apps/cli/dist/main.js task list --status pending,running --limit 20

# 同步单个来源并等待结果
node apps/cli/dist/main.js source sync tencent-social --wait

# 导出职位
node apps/cli/dist/main.js job export "exports/jobs.csv" --format csv --bom
```

参数顺序、画像维护、备份恢复和退出码说明见 [CLI 指南](./cli.md)。

## 7. 开发者验证

修改代码后，至少运行与变更范围匹配的检查：

```shell
pnpm format:check
pnpm typecheck
pnpm test
pnpm docs:check
```

需要完整检查时执行 `pnpm check`。浏览器端到端测试和依赖边界等专项命令可从根目录 `package.json` 查询。浏览器 E2E 依赖 Playwright 自带浏览器（含 WebKit，系统 Chrome 不能替代），首次运行前安装：`pnpm --filter @jobhunter/web exec playwright install chromium webkit`。

## 8. 继续了解项目

- [CLI 指南](./cli.md)：命令参数、JSON 输出、备份和恢复。
- [总体架构](./arch/overall-arch.md)：进程职责、模块边界和数据流。
- [功能规格索引](../specs/README.md)：当前能力及实现状态。
- [招聘来源支持矩阵](../packages/recruitment/SUPPORT_MATRIX.md)：各企业来源的覆盖范围与限制。
