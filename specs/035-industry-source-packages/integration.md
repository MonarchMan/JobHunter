# 公司与行业插件接入

## 新增公司

1. 在 `packages/recruitment/src/sources/companies/<company>/catalog.ts` 导出 `companySourcePlugin: CompanySourcePlugin`。只声明纯数据：公司、逻辑渠道、物理来源、配置及默认限流。ID 和 slug 一经使用保持稳定。
2. 在同目录 `runtime.ts` 导出 `companySourceRuntime: CompanySourceRuntime`，引用上述插件，并在 `registerAdapters` 中注册现有 `JobSourceAdapter` 契约的实现。采集代码、公司协议和测试仍归公司目录；分页、去重和健康判定复用公共规则。
3. 在所属行业的纯入口和运行时入口各加入一次公司引用，顺序一致。运行时会逐项校验两者来自同一公司插件，并检查所有非 blocked 来源均可解析配置。blocked 来源可只有诊断目录，不需要伪造适配器。
4. 添加离线协议样本与同步测试；通过线上验收前使用 experimental 或 blocked，不声明已经支持。

## 新增行业

1. 提供 `IndustrySourcePackage`：稳定包 key、显示名称及公司插件数组。行业名称允许重复；同一公司由一个插件拥有，在一次宿主组合中只声明一次，避免重复采集。
2. 提供 `IndustrySourceRuntime`：引用纯 manifest，并按相同顺序组合公司 runtime。
3. 在 `industry-packages.ts` 的 `firstPartyIndustryPackages` 加入 manifest；在 `default-runtime.ts` 的 `availableRuntimes` 加入运行时供应。启用选择只有前一个清单；后者不会自动启用未选择行业。Web、CLI 和生产 Worker 共用这份选择。
4. 执行公司目录、行业组合、真实 Worker 同步及来源页面查询回归。测试也可直接调用 `composeSourceRuntime` 并通过 `sourceComposition` 注入 Worker，Web/CLI 通过 `sourcePackages` 注入同一组 manifest。

## 数据与执行边界

- Web/CLI 读取 `@jobhunter/recruitment/catalog-data`；Worker 装配使用 `@jobhunter/recruitment/source-runtime`。目录模块不能导入 runtime、数据库或浏览器。
- 物理来源从渠道目录派生；不要另维护一份物理来源数组。物理枚举顺序为公司、渠道、来源；查找特定来源使用 adapter key 或 ID。
- `createRecruitmentTasks` 必须接收 `sourceComposition`，空集合保持空，不自动注册默认行业。Worker 初始化使用该目录进行幂等种子写入和限流装配。
- 公司、渠道、来源身份冲突，以及运行时缺失、额外注册和配置不合法都会阻止组合。来源状态、用户启停和历史职位不因目录迁移被重置。
- 本阶段只支持编译期接入，需要重新构建并重启。已有数据库中包含未声明的官网来源时拒绝启动并指出来源，不能通过删清单卸载；不自动删除、禁用或重置历史数据。
- 招聘平台继续使用独立连接器与生命周期，平台插件化属于后续工作。

## 验收入口

- `packages/recruitment/test/sources/industry-packages.test.ts`：完整旧目录摘要、实际注册、冲突与配置失败、空集合、纯目录构建依赖。
- `packages/recruitment/test/industry-packages.integration.test.ts`：两个合成行业经真实任务队列和 Worker 同步，重复 ID 去重、职位入库、列表和详情查询、来源健康及缺失插件拒绝。
- `packages/recruitment/test/first-party-sources.integration.test.ts`：既有官网同步行为及用户配置保留。
- `apps/web/test/industry-packages.e2e.test.ts`：自定义行业经过 Web 宿主初始化、同步后在页面查询服务可见，以及空集合和移除插件的启动行为。
