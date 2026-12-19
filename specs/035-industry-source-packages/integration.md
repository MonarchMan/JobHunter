# 官网行业插件接入

## 新增公司

标准企业优先使用 `catalog/definitions` 中的构造函数。显式填写行业、公司编号和来源编号。北森使用 `defineBeisenCompany`，一个渠道需要多类职位时填写同一个门户的 `categories`。大易使用 `createDayeeCompanyMember`，同渠道其他分区需分配独立后缀。飞书、Moka 详情、Moka 展开卡片及前程无忧校招专题使用 `defineOfficialPortalCompany` 的 `protocol`，在公司目录内提供实际需要的招聘性质回退、项目、雇主或网申编号。

1. 在 `packages/recruitment/src/sources/companies/<company>/catalog.ts` 导出 `companySourceMember: CompanySourceMember`，声明公司、逻辑渠道、物理来源、配置和默认限流。ID 和 slug 一经使用保持稳定。
2. 标准协议或纯人工入口只需声明目录。确有定制采集逻辑时，在同目录 `runtime.ts` 导出 `companySourceRuntime: CompanySourceRuntime`，在 `catalog/custom-runtimes.ts` 静态导出一次。`member` 指向纯目录，`adapters` 按 adapter key 提供注册函数，每个函数只注册一个适配器。blocked 来源可只有目录。
3. 在各所属行业清单引用同一公司成员。跨行业的同一物理来源须使用相同协议配置或同一专用注册函数。标准协议的工厂在 `catalog/protocol-runtime.ts`，共享来源会自动去重。
4. 添加离线协议样本与同步测试；通过线上验收前使用 experimental 或 blocked，不声明已经支持。

岗位方向下推须在企业目录或专用工厂显式声明已核实的映射。浏览器列表可复用 JSON 重放时，在企业目录提供协议策略并注册到 `catalog/browser-json.ts`。需要官网客户端或页面操作时，将专用驱动注册到 `sources/browser-collectors.ts`。新增协议键同步更新 `source-core/contract.ts`，只在匿名页面中执行，不在 Worker 按企业分支。

## 新增行业

接入时主动完成[岗位方向核验](../042-industry-job-taxonomy/spec.md)，无需等用户另行提出。

- 从官网选取代表性职位，对照标题、职类与职责确定所属一级分类。先核对公共和其他行业的二级方向，同义名称补别名，缺少专业方向时再新增。若已有方向完全覆盖，直接复用，避免为每个行业重复命名。
- 在 `packages/recruitment/src/domain/job/industries/<key>.ts` 声明行业键和非空的 `jobDirections`，将声明加入 `domain/job/directions.ts` 的 `firstPartyIndustryDirections`。行业清单和岗位分类复用同一份声明。
- 在 `packages/recruitment/test/sources/job-taxonomy.test.ts` 增加典型职位和易混淆职位的独立预期值，覆盖专业方向、别名及部门名称干扰。核对个人资料、职位筛选、同步与评分使用相同的分类。

1. 提供带稳定键、显示名称及公司成员数组的 `IndustrySourcePackage`。同一公司在一个包内声明一次，可被其他包按原公司 ID 引用。用 `resolveIndustryDirectory(packages).companyIdsByIndustry.get(key)` 查询成员，不以 `company.industry` 判断归属。默认目录在进程内只合并一次，内置声明保持只读。
2. 在 `industry-packages.ts` 的 `packagesByKey` 注册对应清单。Web、CLI 和 Worker 共用同一行业选择，扩展启停偏好单独控制运行准入。
3. 执行公司目录、行业组合、真实 Worker 同步及来源页面查询回归。可用 `createFirstPartySourceComposition([manifest])` 单独装配行业。合成测试可向 `composeSourceRuntime` 传入纯清单及专用实现，通过 `sourceComposition` 注入 Worker，Web/CLI 通过 `sourcePackages` 注入同一组清单。

## 真实同步验收

从仓库根目录显式运行。默认两轮，每轮执行一次完整来源同步以及该次产生的详情任务，遵循正式分页、限流和缓存策略。仅在隔离库开启目标行业及渠道，使用不限定岗位方向的验收资料，保留地域与正文校验。常规测试不会调用此命令。

```sh
pnpm test:sync --source gzcb.intern,tzbank.intern
pnpm test:sync --industry banking --protocol dayee --company gzcb --rounds 2
```

至少指定一个范围。同项逗号分隔取并集，不同项取交集，每个值都要命中。行业、企业使用清单键，协议使用 `protocol.kind` 或 `custom`，来源使用 `adapterKey`。默认只验收 supported，实验来源须按键显式选择，blocked 不可选。共享来源只运行一次。

每次创建独立的 `var/source-acceptance/run-*/`，保留 SQLite 与逐行 JSON 报告 `report.jsonl`。只有写出 `complete` 且命令成功退出才代表整组通过。见到验证、限流、重试等待、覆盖异常或数据不一致时停止，按最后一个来源、轮次和任务 ID 查库复核。每轮观察、累计库存、跨轮增减分开核对，官网参考总数不作为验收门槛。

混合入口若允许多种招聘性质或官网未标性质，在 `test/source-acceptance/expectations.ts` 按来源键声明预期。分流后的实习等专属入口保持单一性质。不同系统默认可以重号，共用职位编号的同渠道分区须在 `sharedPartitions` 声明，验收按轮检查重复。

延后详情的 `details[].completed` 仅计本次实际写入成功缓存的项。官网缺正文、过期跳过、确认关闭分别计入 `skippedMissingOfficialBody`、`superseded`、`closed`。本轮直接复用的成功缓存计入 `cachedDetails`，不再创建补全任务。

## 数据与执行边界

- Web/CLI 读取 `@jobhunter/recruitment/catalog-data`；Worker 装配使用 `@jobhunter/recruitment/source-runtime`。目录模块不能导入 runtime、数据库或浏览器。
- 物理来源从渠道目录派生；不要另维护一份物理来源数组。物理枚举顺序为公司、渠道、来源；查找特定来源使用 adapter key 或 ID。
- `createRecruitmentTasks` 必须接收 `sourceComposition`，空集合保持空，不自动注册默认行业。Worker 初始化使用该目录进行幂等种子写入和限流装配。
- 公司、渠道、来源身份冲突，以及运行时缺失、额外注册和配置不合法都会阻止组合。来源状态、用户启停和历史职位不因目录迁移被重置。
- 本阶段只支持编译期接入，需要重新构建并重启。已有数据库中包含未声明的官网来源时拒绝启动并指出来源，不能通过删清单卸载；不自动删除、禁用或重置历史数据。
- 招聘平台使用独立的静态插件与会话生命周期，见 [ADR-0072](../../docs/adr/0072-builtin-platform-plugins.md)。行业包与平台在 [扩展管理](../038-extensions/design.md) 共用启停入口和媒体查找规则。

## 验收入口

- `packages/recruitment/test/sources/industry-packages.test.ts`：完整旧目录摘要、实际注册、冲突与配置失败、空集合、纯目录构建依赖。
- `packages/recruitment/test/industry-packages.integration.test.ts`：两个合成行业经真实任务队列和 Worker 同步，重复 ID 去重、职位入库、列表和详情查询、来源健康及缺失插件拒绝。
- `packages/recruitment/test/first-party-sources.integration.test.ts`：既有官网同步行为及用户配置保留。
- `apps/web/test/industry-packages.e2e.test.ts`：自定义行业经过 Web 宿主初始化、同步后在页面查询服务可见，以及空集合和移除插件的启动行为。

## 维护渠道补充链接

在公司的逻辑渠道中通过 `channel.links` 声明活动，键在该渠道内唯一。每项包含展示文字 `label`、已核实的公开地址 `url` 和带时区的失效时刻 `expiresAt`。官方只给出截止日期时，取当地次日零点；没有公布期限时填写项目最晚展示时刻，并在清单注释中注明依据。

同一活动变更入口时修改原键，不同批次各用独立键。核实提前结束或页面已删除时直接移除该项。请求超时、限流或微信验证页不足以确认失效。链接不需要适配器或数据库迁移。
