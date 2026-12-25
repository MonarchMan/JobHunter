# 018 逻辑渠道与物理来源映射设计

> 状态：Implemented

## 稳定身份

SourceChannel 保存公司、招聘类型和渠道开关。JobSource 拥有入口、协议、游标、配置和限流，物理来源只属一个逻辑渠道。职位始终以物理来源和外部 ID 去重。[ADR-0009](../../docs/adr/0009-logical-channels-and-physical-sources.md)

## 支持与健康

逻辑支持状态不另存一份可漂移的字段，而由 required 成员计算：

```text
supported    := required 非空且全部 supported
blocked      := required 为空，或 required 全部 blocked
experimental := 其他组合
```

逻辑健康为查询时派生摘要：有效 required 来源全部 healthy 时为 healthy；任一 unhealthy 时为 degraded；全部不可运行时为 unhealthy；没有运行证据时为 unknown。该摘要只服务展示，不覆盖成员健康，也不参与来源级重试。

## 调度与对账

按活动招聘类型和公司、渠道、物理开关筛选来源，按渠道合并任务。计划覆盖以逻辑渠道 ID 为键，只启用组内首个计划，其他成员展示共享计划。各来源独立维护采集参数、游标、失败与缺失计数，切换渠道时对账待执行任务与周期计划。

在 `application_settings` 中以 `sources.disabledChannels` 保存用户手动停用的渠道 UUID。非活动招聘类型、缺少受支持来源等系统停用原因不写入偏好。按活动类型、受支持来源和手动偏好计算 `source_channels.enabled`，只写有差异的行，不改变物理来源开关。

首次更新目录或切换类型前，根据旧数据初始化一次停用偏好。原对账使用同一时间戳写入活动类型和所有渠道，因此只纳入原活动类型中在上次对账时已有受支持来源、之后又单独停用的渠道。来源健康更新不影响判断。即使无匹配也记录空数组，避免以后把新入口或系统关闭的渠道误判为手动停用。

Web 写入口与 CLI、Worker 初始化复用来源计划对账的写事务，先应用设置或开关，再按最新有效成员重组计划。保存同值设置和同定义计划时保留时间戳及下次调度时间，任何一步失败时回滚该次变更。
