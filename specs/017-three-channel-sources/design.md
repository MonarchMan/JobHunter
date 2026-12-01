# 017 官网三渠道来源设计

> 状态：Implemented

## 逻辑矩阵

公司具有实习、校招、社招三个稳定逻辑渠道。由真实官网拓扑决定实际来源数量，跨渠道职位不能凭标题猜测。一个入口缺失时渠道可显示 blocked，无需构造占位适配器。[ADR-0009](../../docs/adr/0009-logical-channels-and-physical-sources.md)

## 目录与执行

按公司和渠道身份幂等对账，保留已有物理来源 UUID、用户开关和引用。逐个物理来源注册、限流并判断覆盖；多成员或空成员的聚合语义见 [018 规格](../018-logical-source-mapping/spec.md)。
