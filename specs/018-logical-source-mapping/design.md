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

按活动招聘类型和公司、渠道、物理开关筛选来源，按渠道合并任务。相同周期与时区只启用组内首个计划，其他成员展示共享计划。各来源独立维护游标、失败与缺失计数，切换渠道时对账待执行任务与周期计划。
