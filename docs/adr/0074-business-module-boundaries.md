# ADR-0074：按业务能力划分四个模块

> 状态：Accepted
> 日期：2026-12-02

## 决策

TypeScript 严格模式与 pnpm workspace 承载模块化单体。recruitment 拥有招聘、接入与招聘流程，user 拥有资料、简历与面试准备，matching 拥有匹配。common 只拥有配置、日志、存储机制、任务与模型运行时。业务 Schema、仓储与 Prompt 随所属模块维护。

recruitment、user 只依赖 common；matching 经两者的纯公开查询契约访问数据。跨模块只导入公开入口，契约不得加载数据库、浏览器或模型 SDK。用例声明端口，适配器实现端口；CLI 和 Web 组合根负责装配，业务模块提供任务处理器。

## 原因与影响

按业务能力聚合避免一个功能散落在多组技术包；接口隔离使页面只读查询与任务执行能共享类型且独立加载。依赖检查应阻止反向导入和越权访问数据。Node 最低支持范围见 [ADR-0058](0058-node-minimum-version.md)，任务宿主见 [ADR-0065](0065-single-host-dynamic-thread-pool.md)。

[四模块设计](../../specs/032-business-module-consolidation/design.md)
