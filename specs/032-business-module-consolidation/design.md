# 032 四模块业务聚合设计

> 状态：In Progress

## 模块所有权

recruitment 拥有职位、来源、招聘平台、邮件及申请进度；user 拥有资料、画像、简历与面试准备；matching 持有匹配输入身份与派生结果；common 提供共享机制。业务模块声明用例端口并实现自己的持久化，公共迁移执行器接收组合根注册的迁移。[ADR-0074](../../docs/adr/0074-business-module-boundaries.md)

## 入口与进程

CLI 和 Web 是进程入口并完成依赖装配。业务模块经任务工厂提供处理器，common 提供宿主、调度、线程池、租约和执行门控。每个数据目录单宿主。[ADR-0065](../../docs/adr/0065-single-host-dynamic-thread-pool.md)

## 边界验证

检查 workspace 依赖、公开子路径及实际模块加载图。纯契约不得间接加载浏览器、模型 SDK 或数据库，仓储查询保持数据所有权；跨模块评分分页组合遵循 [ADR-0070](../../docs/adr/0070-page-bounded-job-scores.md)。
