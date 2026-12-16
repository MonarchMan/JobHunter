# JobHunter UX Contract

## Product context

- 资料保留“职位类别”下拉框，另增“意向岗位”具体职位名称输入；平台日常获取展示并使用默认第一份资料的意向词，按配置逐词取得指定批数，不能把大类／细分岗位或旧推荐流显示为本次搜索。修改资料后须显式重新连接。沿用现有输入、占位提示、任务进度和职位页，不增加视觉令牌。依据 028 规格 PLT-020～023；未完成的线上验证列在 028 任务清单，不以入口可见表示已经整批通过。

- 智联日常自动连接采用首页认证 → HTTP 搜索与详情（028 招聘平台设计），不要求官网搜索或点击详情。关键词来自资料，不再提供第二份关键词输入框；Web 默认城市不限、默认排序，CLI 单词调试可显式传入城市编号。活动连接固定词集，认证仅留 Worker 内存，普通查询不进入应用页面 URL。既有校园／显式目标调试协议保留。

- 日常平台获取复用 PlatformBrowser，同时用于职位页与来源页。职位页选定平台后原地按配置获取并在终态刷新本地列表；全部平台提示先选择，不默认采集 BOSS。主要按钮说明授权最小上下文与创建 Worker 专用页，共享默认 Chrome 配置登录态、不接管已有页。取消标签页选择及 ID 输入，高级设置仅保留调试路径。初始化提示指向专用页，不暗示原页查询条件自动继承。沿用原任务进度、幂等提交和冻结恢复，不变更视觉令牌。依据 ADR-0054。

- 平台工作区沿用共享 PlatformBrowser 的内联状态区：当前任务显示真实阶段、候选／已处理／已入库／排除数量；总量未知不显示虚假百分比。失败和取消保留本批统计及职位入口，脱敏类别、业务码、原因与恢复指引分开显示，不将所有异常描述成登录失败。断线由本地事件同步为不可用，刷新不访问官网；旧成功批次明确标为历史。依据 028 规格 PLT-004／006／014／018，不改变视觉令牌。

- 猎聘沿用 PlatformBrowser，入口为 provider=liepin；日常在专用搜索页逐批读取，详情由独立后台页核对，不要求切换首页推荐排序。失败保留当前进度，不把推荐样本或部分详情成功当作整批验收；轮询、恢复、禁用态与其他平台一致。依据 028 规格 PLT-004／007／018／021。

- 平台与官网统一使用“职位”页，来源类型默认官网，切换平台默认全部招聘类别，并可筛选具体平台；来源类型作为列表范围切换位于“职位列表”标题栏操作区，控件复用紧凑宽度的 authored SelectField，不追加重复字段提示。招聘平台固定在来源类型左侧，官网来源时保留空槽位，使来源类型在切换前后位置稳定；分页沿用统一职位表格。窄屏职位卡片与桌面公司列复用同一公司 Logo。来源页保留连接和显式获取按钮，不再展示摘要职位卡片或点击保存；批次后台自动补齐详情并逐条入库，失败／取消保留已提交结果，显示稳定的职位页入口及实际入库数量（旧任务无计数则不宣称成功保存）。读取频率、保留策略不变，列表刷新不采集。依据 ADR-0045、PLT-018。

- 前程无忧复用 PlatformBrowser 表单、状态和任务轮询，URL 使用 provider=51job；平台名称只显示“前程无忧”。专用页持续观察官网请求，首批需要官网自然产生模板；显式获取下一批时只执行一次正常分页，职位仍由独立 HTTP 获取，JSON 正文直接复用。未声明 JSON 类型的响应和官网验证分别提示明确的恢复路径，不伪称已经入库或自动绕过验证。依据 028 招聘平台设计，其他平台交互保持不变。
- Audience: 使用本地 Web 管理台完成职位发现、匹配判断与运行诊断的个人求职者。
- Primary jobs: 建立画像、筛选职位、查看匹配证据、管理招聘来源、恢复失败任务。
- Target market(s): 中文本地个人使用场景。
- Active locales: `zh-CN`。
- Language/content register and native-review policy: 直接、克制、以用户对象为中心；技术标识只在诊断详情出现。
- Timezone/calendar policy: 沿用系统记录的 ISO 时间并用 `zh-CN` 格式显示，不改变领域时区语义。
- Accessibility target: WCAG 2.2 AA。
- 平台推荐浏览按 028 规格使用“下一批”顺序游标，不展示虚构总页数；页面轮询只查询本地任务，刷新不重复采集。连接表单使用应用字段校验，失败保留输入并聚焦无效字段。
- BOSS 与智联共用平台浏览表单，通过 URL 链接切换 provider；切换卸载旧面板并取消其本地轮询，不断开后台连接。智联根据所选官网页面固定校园推荐或主站搜索协议，提示授权后切换校园分类或正常搜索并打开详情。主站支持范围明确为关键词／城市／经验与默认排序，不提供未实现筛选控件；查询只留连接内存，不进入站内 URL，改动需重新连接。智联统一使用“读取下一批职位”，不把搜索结果称为推荐。不展示未经证实的登录失败；隐藏页面暂停轮询，恢复时仅读取本地状态。依据 028 招聘平台规格与设计。
- 平台职位详情按 PLT-017 在客户端可见展示后一次性 POST 记录交互；预取、隐藏页和后台轮询不计。失败在详情保留内联说明及显式重试，不伪造保存成功。清理状态只读真实配置，读取失败显示未知，不提供隐式启用。

## Business-context sources

| Domain / scope     | Authoritative source                              | Source type | Reviewed date |
| ------------------ | ------------------------------------------------- | ----------- | ------------- |
| Web 行为与安全     | `specs/011-web-console/spec.md`                   | 产品规格    | 2026-08-24    |
| Web 技术与异步任务 | `specs/011-web-console/design.md`                 | 技术设计    | 2026-08-24    |
| 删除与敏感数据     | `specs/013-resume-driven-intake/spec.md`          | 产品规格    | 2026-08-24    |
| 进程与任务职责     | `docs/arch/worker-and-concurrency.md`             | 架构文档    | 2026-08-24    |
| UI 重设计          | `specs/014-ui-redesign/spec.md`                   | 产品规格    | 2026-08-24    |
| 项目拷打与面试准备 | `specs/020-interview-project-drill/spec.md`       | 产品规格    | 2026-08-29    |
| 个人面经导入       | `specs/021-interview-experience-intake/spec.md`   | 产品规格    | 2026-08-30    |
| 网友面经联网研究   | `specs/024-community-experience-research/spec.md` | 产品规格    | 2026-08-30    |

- `/extensions` 以平铺列表展示实际安装的扩展，名称下方为类别，旁侧开关独立于详情选择。列表与标题复用 Logo 或默认扩展图标。详情先显示较小的次要属性，再展示正文，窄屏返回时焦点回到原列表项。依据 038 规格。

## Visual contract

职位详情遵循 ADR-0051，仅展示当前内容和对应匹配结果，不提供职位版本时间线。内容变化后旧评分/建议删除，沿用“尚无匹配结果”的空状态和手动评分入口。

- Project `docs/arch/ui/DESIGN.md`: `docs/arch/ui/DESIGN.md`。
- Token ownership model: 现有运行时 CSS 为规范所有者，`docs/arch/ui/DESIGN.md` 镜像批准值。
- Runtime design-system/token source: `apps/web/app/styles/tokens.css` 中唯一的 `:root`。
- Mapping/export/adapters: `apps/web/app/styles.css` 按稳定顺序装配全局分片；CSS 变量直接供全局共享类和路由级 CSS Modules 消费，无生成适配器。
- Token drift gate: DESIGN lint、旧绿色/原始色值搜索、代表页面视觉验证。
- Supported themes: 仅亮色；强制颜色模式交给系统。
- Design-context owner/review policy: 修改共享视觉令牌时必须同步更新 `docs/arch/ui/DESIGN.md`。

## Canonical UI Map

| Capability      | Canonical owner                      | Source of truth        | Allowed variants              | Verification      |
| --------------- | ------------------------------------ | ---------------------- | ----------------------------- | ----------------- |
| Table Selection | `jobs-table.tsx` 职位批量选择        | 014 规格               | 桌面表格 / 移动记录卡         | E2E               |
| Select/Listbox  | 共享 `SelectField` / 原生 `select`   | 本契约                 | authored / native             | 键盘 + 弹层几何   |
| Combobox        | 共享 `CompanyCombobox`               | 014 规格               | authored                      | 键盘 + 弹层 + IME |
| Date            | 共享 `DatePicker` / 原生日期时间输入 | 本契约与 014 规格      | authored / native / ISO-shell | locale + E2E      |
| Form            | 页面表单 + 共享全局字段状态          | Schema 与本契约        | edit/upload/filter            | validation E2E    |
| Scrollbar       | 全局应用样式                         | docs/arch/ui/DESIGN.md | stable gutter 例外            | computed style    |
| Toast           | 顶部居中、最多三条、不占布局空间     | 本契约                 | success/warning/error         | live-region test  |
| CRUD            | Route Handler + 应用服务             | 011/013 规格           | stay/queued                   | full-flow E2E     |

## Component behavior

职位类别级联（UIR-043）：类别与细分合为共享 `SelectField` 的两级入口，先选类别，再在对应细分及“不限”中确认；显示“大类 / 细分”，不限存为 null。返回上一级、Escape 或点击外部不提交中间大类；完成后一起更新两字段，关闭恢复触发焦点。不增加品牌令牌，不改变独立意向输入。

| Component    | Default        | Hover           | Focus            | Active         | Disabled       | Busy                  | Error             |
| ------------ | -------------- | --------------- | ---------------- | -------------- | -------------- | --------------------- | ----------------- |
| Button       | 明确强调/意图  | 颜色 + 1px 位移 | 3px 主色环       | scale 0.98     | 无事件、低对比 | 尺寸不变、文字/指示器 | 危险色 + 文字     |
| Icon button  | 有可访问名称   | 背景变化        | 同按钮           | 轻微缩放       | 同按钮         | 固定尺寸              | 同按钮            |
| Input        | 中性边框       | 边框加深        | 主色环           | n/a            | 只读视觉       | 提交控件拥有 pending  | 错误边框 + 说明   |
| Secret input | masked         | 同 Input        | 同 Input         | n/a            | 同 Input       | n/a                   | 不在 Toast 暴露值 |
| Search       | 非空时提供清除 | 同 Input        | 同 Input         | n/a            | 同 Input       | 保持尺寸              | 保留查询可恢复    |
| Textarea     | resize none    | 同 Input        | 同 Input         | n/a            | 同 Input       | 保留内容              | 内联错误          |
| Table/list   | 稳定行高       | 可操作行轻底色  | 行内控件可见焦点 | 无整行 pressed | n/a            | 框架稳定              | 内联错误/恢复     |

## Dataset navigation

- Job dates: 职位桌面表格与移动卡片仅使用来源 `publishedAt` 展示发布时间，空值显示「—」。官网更新日期变化时跟随，未变化则保留。日期按 zh-CN／Asia/Shanghai 格式化，发布时间排序与显示字段一致。依据 SYNC-004/005、WEB-002。
- 职位列表缺失的匹配分数及详情缺失的经验、学历和用工类型均显示「—」。零分显示数值。依据 WEB-002、WEB-003。

- Admin tables: 服务端数字分页。
- Exploratory lists: 同样使用规格要求的数字分页，不使用无限滚动。
- URL state: 保存已提交搜索、筛选、排序和页码；敏感值不得进入 URL。
- Page size: 沿用服务端契约，职位优先 20 条，其他列表按现有分页 DTO。
- Empty/no-results/error/loading treatment: 保持列表框架或兼容最小高度，提供一个主要恢复行动。
- Back/scroll restoration: 返回时由 URL 恢复筛选和分页，浏览器恢复滚动。
- Selection scope: 职位列表仅选择当前页；批量评分明确显示所选数量。

## Flow ledger

| Operation                  | Trigger                | Pending                                | Success destination  | Success feedback   | Failure recovery     | Focus outcome                | Source ref |
| -------------------------- | ---------------------- | -------------------------------------- | -------------------- | ------------------ | -------------------- | ---------------------------- | ---------- |
| Edit profile/settings      | 保存按钮或设置控件     | 控件尺寸稳定并禁用重复提交             | 留在当前页           | 内联“已保存”       | 保留输入并显示错误   | 回到触发控件/首错字段        | 011        |
| Select sync channel        | 设置页招聘渠道单选组   | 保存按钮尺寸稳定并禁用重复提交         | 留在设置页           | 内联“已保存”       | 保留选择并显示错误   | 回到保存按钮                 | 018        |
| Search/filter              | 搜索                   | 保持列表框架                           | 同列表 URL           | 结果总数           | 清除或修改筛选       | 返回筛选控件                 | 011        |
| Upload/background job      | 文件选择/同步/匹配     | 立即显示已入队状态                     | 留在当前上下文       | task ID 与状态     | 重试或前往任务详情   | 回到触发控件                 | 011/013    |
| Polish resume sections     | 生成 AI 润色建议       | 按钮尺寸稳定、阻止重复提交             | 留在在线简历         | 持久内联建议状态   | 保留草稿并允许重试   | 返回生成按钮或“应用到草稿”   | 007        |
| Confirm sync scope         | 来源页同步入口         | 目标岗位未确认时保持禁用               | 前往个人资料         | 已确认的目标大类   | 返回来源页后重试     | 聚焦个人资料中的目标岗位字段 | 013        |
| Cancel task                | 取消按钮               | 禁止重复触发                           | 留在任务列表         | 内联状态更新       | 可重试失败操作       | 回到操作按钮                 | 011        |
| Hard-delete resume         | 影响预览 + 输入 DELETE | 最终按钮 busy                          | 留在资料页并跟踪任务 | 删除任务已创建     | 影响变化时重新预览   | 初始聚焦取消，失败回确认字段 | 011/013    |
| Start project drill        | 建立会话 / 生成下一题  | 流式展示真实生成阶段，按钮稳定且可取消 | 留在项目档案         | 展示已校验问题     | 保留会话并直接重试   | 回到当前问题推进点           | 020        |
| Resume drill session       | 选择已暂停或已完成会话 | 禁用重复提交                           | 留在项目档案         | 会话恢复为进行中   | 待处理任务结束后重试 | 聚焦恢复会话的当前推进点     | 020        |
| Submit drill answer        | 保存并分析 / 保存修订  | 原文先持久化，覆盖分析后台执行         | 留在当前项目档案     | 原文已保存         | 保留输入并允许重试   | 回到回答字段或下一步         | 020        |
| Hard-delete dossier        | 影响预览 + 输入 DELETE | 最终按钮 busy                          | 返回准备档案列表     | 删除结果内联       | 影响变化时重新预览   | 取消恢复触发，成功到列表     | 020        |
| Import personal experience | 上传文件 / 在线填写    | 保留所选文件或表单输入并阻止重复提交   | 前往草稿校对页       | 已生成草稿         | 内联说明并允许重试   | 草稿标题或首个警告           | 021        |
| Review experience draft    | 保存草稿 / 接受为历史  | 按钮尺寸稳定；CAS 冲突不清空输入       | 留在详情页           | 内联保存或接受状态 | 刷新后重新核对       | 首错字段或接受状态           | 021        |
| Run community research     | 发布研究任务           | 锁定执行方式；显示真实 Task 并轮询     | 留在研究详情页       | 持久内联任务状态   | 任务诊断或手工导包   | 返回执行方式或任务状态       | 024        |
| Build/export resume draft  | 模板选择/章节失焦/导出 | 保存状态或真实 PDF Task                | 留在制作页           | 持久内联状态       | 保留草稿并重试       | 返回触发字段或导出按钮       | 025        |

## Navigation and responsive behavior

- Recruitment platform workspace: 四平台导航复用来源导航所有者，以 URL 和 aria-current 同步可见选中状态，窄屏两列而非挤压长名称。连接状态使用既有语义色与文字，任务进度和长诊断单独分区且可换行；采集失败不自动展开连接表单，真实采集进度不提示浏览器授权。职位清除普通筛选及空状态恢复保留 provider；任务名称与筛选共用四平台完整映射。依据 PLT-014、PLT-016、PLT-018。

- Dashboard resources: “面试充电站”固定展示八个外部资源，不需要画像或职位；原生链接在新标签页打开，设置 noopener/noreferrer，不携带用户数据。名称、方向与介绍始终可见，统一说明外部网站及可能付费；不做加载动画、点击成功通知或分类筛选。依据 WEB-001。

- Route document title policy: `{页面} — JobHunter`；错误和不存在页面使用真实中文标题。
- Visible heading policy: 中文页面标题与分区标题不叠加装饰性英文眉题；共享 `PageHeader` 不提供 eyebrow 插槽。
- Route error / 403 page behavior: 保留应用壳层，提供返回工作台和相关列表的路径。
- Breadcrumb/tab/route-state policy: 只在真实层级使用返回/面包屑；路由级标签状态进入 URL。
- Sidebar/drawer/bottom-sheet transformation: 桌面侧边导航；窄屏顶部紧凑导航；长详情用抽屉而非底部表单。
- Responsive table strategy: 职位与任务在窄屏使用记录卡；需要横向比较的表格保留明确滚动区域。
- Truncation/full-value access: 表格长文本单行省略，鼠标悬浮或键盘聚焦显示完整值；技术 ID 可截短并在详情提供完整值。
- 表格正文和截断提示内的文字支持原生选区。单元格文字周围留出 6px 的起选范围并显示文本光标，拖选期间暂停打开新的悬停提示。可打开详情的行在起选范围外的留白显示手形光标，点击留白或详情入口打开详情。
- Focus restoration and sticky-obstruction policy: 弹层关闭回到触发控件，固定导航不得遮住聚焦内容。

## Overlays and feedback

- Dialog primitive: 现有应用内 `dialog`，继续统一焦点、Escape、滚动锁定和恢复。
- Destructive confirmation levels: 简历硬删除保留影响预览与输入确认；普通可恢复操作不追加确认。
- Toast placement/duration/deduplication: 短暂操作结果固定在页面顶部居中，以短距离自上而下减速进入、反向加速退出；成功 3 秒、警告 5 秒、错误 6 秒后消失，悬停或聚焦时暂停，最多堆叠三条。字段校验和需要用户持续处理的错误保留内联状态。
- Alert/banner scope and persistence: 字段问题内联、页面问题在内容标题下、全局不可用才使用壳层横幅。
- Tooltip delay/dismissal: 仅用于非通用图标，键盘聚焦可见，Escape 可关闭。
- Unsaved-changes behavior: 在线简历以客户端草稿承载未保存内容；预览读取草稿。当前离页使用浏览器生命周期提示，后续共享路由拦截器可替换为应用内确认。
- Layer/z-index contract: dialog > drawer > popover > dropdown > inline feedback；评分 popover 和 authored Select 使用页面顶层 portal，不能改变表格行高或被滚动容器裁切。
- Profile resume workbench: 在线简历章节使用稳定锚点；宽屏目录在编辑器右侧 sticky 定位，可收起并保留恢复入口，滚动时根据 section 的实时视口位置，以 `aria-current="location"`、浅森林绿背景和紫色决策光标同步页面顶部实际章节；点击锚点后不得提前选中相邻的下一章节。目录切换按钮的悬停与键盘聚焦保持清晰对比，折叠恢复栏不得挤压标题或按钮。1100px 以下转为顶部横向 sticky 目录且不压缩表单。重复条目可增删。底部粘性操作条一次保存完整资料并生成单一版本。预览使用 portal 模态弹窗，读取未保存草稿、过滤空条目和空章节，内部滚动，Escape 关闭并恢复触发按钮焦点；同一导入控件接受 PDF/DOCX 与 JPEG/PNG，图片明确标记为 Worker 后台 OCR，不另设重复入口。
- Profile resume cleanup: 原生日期输入的空字符串在提交前恢复为 `null`；完全空白的重复条目在预览与保存时移除；工作、项目、作品、竞赛、证书或语言条目仍有其他内容但必填名称为空时，提交前恢复该类型稳定的“待填写”名称，保留其他输入并满足画像边界 Schema。
- Profile resume polish: 在线简历只允许选择“项目经历”和“工作/实习经历”生成 AI 润色建议；目标岗位、章节选择和可润色内容在提交前校验。任务完成后先展示与来源条目逐项对应的建议，不自动改写草稿；用户点击“应用到草稿”后只替换所选条目的描述，再由现有“保存简历”显式创建版本。生成期间保持草稿可编辑，失败保留选择与输入并提供重试，普通任务诊断不展示润色正文。
- Profile resume polish layout: 未生成建议时使用紧凑两行工具条，桌面端将标题上下文与事实边界、润色范围与生成操作分别同排；复选框保留原生语义但由组件拥有稳定尺寸，标签始终水平排版。窄屏按阅读顺序换行且保留全部说明与操作，建议生成后才扩展预览区域。
- Profile date inputs: 经历、项目、竞赛和证书日期使用原生 `date`；接受 Edge/Chrome 平台弹层的本地化、月/年切换和键盘行为。起止时间额外使用应用拥有的只读 ISO 表面，透明原生输入仍是实际交互与无障碍所有者，应用不仿制日历弹层。
- Date ownership: `premium-ui.json` 中的 `native` 表示仓库允许有明确场景的原生日期/时间输入，并不排斥本表列出的 authored 变体。个人资料的到岗、履历等日期沿用平台弹层；设置中的定时同步执行时间使用平台 `time` 输入；面试准备的历史面经日期与网友面经发布日期范围要求弹层与输入框等宽，统一复用共享 `DatePicker`，不回退到平台弹层。
- Profile date ranges: 教育、工作和项目的开始/结束日期由同一字段组拥有；桌面端该组占一列（半行，外宽与普通字段一致），内部两个日期等宽同排，移动端扩为整行；应用表面固定显示 `YYYY-MM-DD`，旧的月份值载入时补齐为当月首日，保存值统一为完整 ISO 日期字符串。标题沿用普通字段的正常字重、行高和标签间距，日期控件顶边与同行普通输入框对齐。
- Job title navigation: 职位列表的职位名称直接使用 `detailUrl` 在安全新标签页打开官网详情；站内 `/jobs/[id]` 是诊断详情而非列表默认落点，其历史修订读取必须兼容数组式和对象式 change set。
- Job row navigation: 职位行/移动卡片的非交互区域进入站内详情，匹配分数区域提供不带重复“查看详情”文字的原生详情链接，作为键盘和新标签入口。桌面职位行的数据单元格统一垂直居中。复用共享 `openLinkedRow` 保护官网标题、投递、评分、勾选和 portal 控件，选中文字及修饰键点击不导航。站内详情携带画像与列表 returnTo，返回恢复筛选和页码；官网标题行为不变。依据 WEB-003 补充验收。
- Professional skills: 在线简历用单一多行文本编辑“专业技能”，每行保存一条完整事实句子，预览和模板导出以无序列表显示；解析得到的结构化 `skills`/`domains` 继续供匹配使用，不得回填为大量零散名词。
- Resume template studio: 在线简历使用共享 `SelectField` 选择内置模板并创建或恢复唯一草稿；`/resume-studio/[draftId]` 使用沉浸式壳层、与 A4 画布水平中心对齐的顶部章节排版工具、紧凑章节索引和完整 A4 画布。画布中的投递字段点击后直接原位编辑，章节索引提供键盘定位，未添加章节仅通过左侧 + 添加，新增后 + 禁用且删除启用；空白已添加状态随草稿恢复；求职方向合并到基本信息并显示在姓名右侧。当前章节支持字号、字距和行高调整。右上“预览”位于“导出 HTML”左侧，使用当前模板与本地输入生成非交互 A4 快照，隐藏空章节和编辑标记，关闭后焦点返回触发按钮；该流程不复用在线简历预览。字段失焦保存，排版和结构动作立即保存；revision 冲突保留输入、显示持久错误并阻止导出。画像版本变化只提示，不自动覆盖；确认重建保留头像。PDF 轮询真实 Worker Task，界面统一使用“生成/导出”而非“下载”。轻量返回按钮和任务标题按钮保持透明背景，悬停仅改变文字颜色。
- Intended roles: 在线简历保留“职位类别”下拉框（`targetRoles`）与细分岗位；新增整行“意向岗位”输入，独立保存多个具体 `intendedRoles`。输入框唯一提示为 placeholder“填写具体职位名称，多个岗位用逗号分隔”，有值时消失，无框外帮助。旧资料缺少新字段时保持空白，不复制大类。官网同步与匹配仍使用原类别；平台只用意向词。缺词时禁用获取并提供资料编辑入口；已连接时提供“按当前资料重新连接”，不暗改旧词集。
- Recruitment matching facts: 求职意向可补充细分岗位、学籍/应届身份、毕业届别和实习可用时间，空值保持未知；单选复用 `SelectField`，到岗日期接受原生 date 平台弹层，整份显式保存及失败草稿保留沿用在线简历。职位详情对 v2 展示招聘类别、证据完整度和暂定标记，未知和不适用分项不伪装为普通零分，v1 不伪造新指标。依据 MCH-014～016。
- Filter and profile selectors: 职位筛选的招聘类别、职位类别、状态、排序、个人资料版本，以及个人资料页的全部单选统一使用共享 authored `SelectField`，因为这些工作流的弹层宽度、边框、间距和定位属于应用契约；共享组件同时支持 URL 表单默认值和在线简历受控草稿值，弹层默认在触发框下方左对齐展开、与触发框等宽。来源设置中明确接受平台弹层的单选继续使用 native 变体。
- Select ownership: `premium-ui.json` 中的 `native` 表示仓库允许明确选择平台弹层的简单单选，不替代共享 authored `SelectField`。来源公司渠道、项目拷打档位和网友面经研究语言使用原生 `select`；独立导出的可编辑简历 HTML 也用原生单选选择新增板块类型，以保持文件自包含。这些选项少且无需应用控制弹层几何，保留浏览器键盘与屏幕阅读器语义。

## Async and resilience

- Mutation default: 悲观提交；耗时操作仅入队。
- SQLite maintenance audit: `maintenance.sqlite` 在桌面任务表、移动记录卡和详情中统一显示“系统自动维护”，不提供普通队列重试或取消；服务端同样拒绝这两类操作。维护写锁期间使用可重试 503，保留当前页面上下文。来源：`specs/012-operations/spec.md` OPS-013、OPS-015。
- Idempotency and duplicate-submit policy: mutation 使用现有 CSRF/idempotency，提交期间禁用重复触发。
- Auto-save/draft recovery: 设置通过“保存设置”显式提交，复选框修改仅更新本地草稿；在线简历显式整份保存。失败与版本冲突均保留客户端输入，不自动覆盖新版本。自动评分勾选表示启用，取消表示停用，保存后才影响未来新修订的任务创建，见 WEB-016。
- Resume studio auto-save: 模板草稿在字段失焦或结构操作后保存，状态明确区分未保存、正在保存、已保存、失败和 revision 冲突；导出必须等待当前保存结束，离线或冲突时不得伪造成功。
- Offline/read-stale/write behavior: 离线写入失败并保留上下文，不伪造成功。
- Retry/backoff/timeout behavior: 使用现有任务策略；UI 只展示真实状态和可用重试。
- Version conflict and multi-tab behavior: 画像更新沿用版本条件，冲突时重新加载并保留可复制输入。
- Session expiry/re-authentication: 当前本地单用户，无登录会话。
- Long-running progress and return path: 页面显示任务状态，并链接到任务诊断。
- Project drill pending ownership: 项目问题在当前 Web 请求中同步生成，界面通过 SSE 流展示由服务端真实执行点驱动的准备上下文、生成、校验和保存阶段，不显示虚假百分比或未校验正文；等待态稳定且允许取消。成功后一次展示通过结构化和证据校验的问题，失败保留会话并允许直接重试。回答分析和 Markdown 投影仍只轮询真实 Task 状态，页面隐藏时不刷新。暂停或完成会话前必须先等待或取消当前操作，迟到 Agent 结果以会话修订号拒绝。
- Project drill index: `/interview` 在同一工作台中展示简历项目队列和准备档案恢复栏；项目摘要只保留足够识别的证据片段，创建或继续操作始终与对应项目同处一行，窄屏保持项目在前、档案在后的自然顺序。只有存在进行中会话的档案使用决策光标。
- Project drill session recovery: 项目档案详情按最后修改时间倒序展示全部会话，并以“会话 - YYYY-MM-DD HH:mm:ss”命名；默认进入 active 会话，否则进入最近修改会话。已完成会话可显式继续，恢复时原 active 会话自动暂停；若其任务仍在处理则保留状态并提示稍后重试。
- Personal experience intake: `/interview/experiences` 使用一个稳定整理台，包含模板预览/下载、单文件选择、在线填写、草稿与已接受历史。模板下载入口显示下载图标和“下载”文字，预览入口显示放大镜图标和“预览”文字；模板正文使用应用内模态弹窗按纯文本展示，支持关闭按钮、Escape、遮罩关闭和触发焦点恢复，不以内联展开改变卡片高度。两种入口都进入相同的可编辑草稿详情；已接受记录只读。不可信文档内容仅按纯文本渲染。删除沿用影响预览、应用内对话框与焦点恢复。
- Community research execution: `/interview/research/[id]` 对当前 `community-research-prompt@v4` 提供“配置模型（默认）”“Codex CLI”“Claude Code”三种模式。配置模型由 Worker 匿名采集并执行逐字证据校验；Codex 和 Claude 使用各自受限网页能力自行联网，不读取本地业务数据。旧版 Prompt 只保留冻结兼容路径。执行方式使用共享 authored `SelectField`，发布后锁定到真实 Task，页面隐藏时暂停轮询，失败保留 Prompt/Schema 导出与手工导包恢复路径。
- Source company card: 官网来源按 companyId 一家公司一卡；列表按可用宽度排布，常用桌面宽度（1280–1440px）为三列，空间充足时增加到四列，较窄时依次收为两列和单列，卡片不随同排较高卡片拉伸。公司名称右侧使用原生单选下拉框，“全部”聚合视图始终存在，实习/校招/社招仅在实际接入时出现。多渠道公司的“全部”使用公司总览，不渲染具体渠道详情；只有选择具体渠道时才出现该渠道运行与高级设置。总览和具体渠道内容直接铺在公司卡片内，不添加独立圆角背景或完整外框；多个来源及指标之间只保留必要分隔线。“全部”和具体渠道内容区使用一致的尺寸基线，切换不引起卡片明显跳变。公司名称以安全的新标签链接到当前选择对应的官方招聘入口；刷新图标按钮固定在右上角、综合状态左侧，并同步当前选择范围（“全部”表示全部启用来源），悬浮或键盘聚焦显示“立即同步”；官网来源分类栏右侧使用同一水平线上的“全部同步”刷新按钮，为所有启用官网来源分别创建幂等任务并保留统一 busy 与内联反馈；公司综合健康取最差渠道状态，渠道切换不改变 URL。
- Source sync prerequisite: 当前画像没有可映射到规范大类的目标岗位时，来源页在标题下显示持久内联提示，所有同步按钮使用真实 disabled 状态并解释原因，唯一主要恢复行动链接到 `/profile#resume-intention`；API 和 Worker 使用同一门禁，不能仅依赖客户端禁用。
- Stale-request cancellation/invalidation and pending-state ownership: 刷新由页面级单一所有者控制，页面隐藏时暂停。
- Dialog/form preservation and retry after mutation failure: 保持输入和弹层上下文，错误可再次提交。

## Validation

- Resume studio Safari boundary: 编辑画布通过 CSP 禁止文档脚本与外部资源，同时允许可信父页事件在 Safari 执行；预览保持禁脚本沙箱。新增、删除、输入失焦保存及重载恢复必须覆盖 WebKit 和 Chromium，见 025 简历编辑设计。

- Resume block actions: 每个文本块（而非章节或整段经历）在悬停／键盘聚焦时显示珊瑚色虚线框与右下方 24px 粉底浮动 +1／+2／+3、删除按钮，不挤占空间。新增插入当前块后，删除仅移除当前块，未添加章节不在正文占位，左侧管理章节增删；有内容的章节删除需应用内确认；新增后聚焦新块。列表以回车续写、行首退格取消圆点，Ctrl／⌘+Shift+8 操作当前段落。预览与导出没有操作栏。

- Resume content blocks: 工作／项目描述在一个编辑区内保留普通段落与列表；回车续写职责，行首退格取消圆点，中文输入法确认不触发快捷键。普通章节可添加 1–3 栏内容块组，每栏允许多段文字和列表。失焦仅保存快照，不重载画布；粘贴只接收纯文本。依据 RTE-003。

- Schema/validation layer: Route Handler 与应用 DTO 的 Zod Schema，客户端负责可读字段反馈。
- Trigger timing: 提交时验证，必要字段可在失焦后显示。
- Error summary/inline policy: 字段错误内联；页面级错误包含稳定恢复入口。
- Server error mapping: 使用稳定 code、用户 message 和 correlationId，不显示堆栈。
- Sensitive-value handling: 简历和密钥不进入 URL、Toast、日志或非必要客户端存储。
- Forms 使用 `noValidate`；阻止重复提交；失败保留输入并聚焦首个错误。

## Permission and clipboard

- Permission UI strategy: 当前本地单用户无角色权限；不可用能力基于系统状态禁用并解释原因。
- Clipboard copy policy: 技术 ID 显示短预览并允许显式复制，反馈不重复敏感值。
- Disabled-state explanation: 非显然原因通过邻近文字或可聚焦说明提供。

## Migration status

- Migration ledger location: `specs/014-ui-redesign/tasks.md`。
- Canonical primitives and owners: `docs/arch/ui/DESIGN.md`、本契约、`styles/tokens.css`、全局样式分片、组件级 CSS Modules 和 `apps/web/app/components`。
- Current risk-prioritized slices: 页面级样式迁移已完成；后续新增页面必须复用现有共享所有者或使用就近 CSS Module。
- Legacy import/token enforcement: 搜索旧绿色直接值、重复 `:root`、原生对话框和页面级反馈色。
- Rollout/rollback and removal gates: 按完整页面工作流迁移，测试失败时可按页面回退，不保留双主题长期分支。

## Verification

- Required static commands: Premium strict audit、`pnpm format:check`、`pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm docs:check`。
- Browser/device/locale/theme matrix: zh-CN 亮色，1280px、768px、390px，正常/减少动态效果。
- Accessibility checks: Playwright + axe、键盘路径、焦点恢复、对比度和语义检查。
- Component-state/visual regression coverage: 工作台、职位、来源、任务、资料、设置代表状态。
- Canonical sibling flow used for comparison: 职位筛选/分页和任务筛选/分页。
- Project audit command/result: 实施完成后记录。
- CRUD full-flow evidence: `apps/web/test/browser/core.e2e.spec.ts`。
- Failure-path evidence: `apps/web/test/browser/accessibility.spec.ts` 与路由 E2E。
