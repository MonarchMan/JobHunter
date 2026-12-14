# 012 配置、可观测性与运维设计

> 状态：Implemented

## 配置与健康

CLI、Web 与宿主共用配置解析器，优先级为临时参数、进程环境、工作区 .env、默认值。doctor 按 Node 下限、路径、数据库、迁移、任务与已配置外部服务分级报告，默认不发起付费调用。[ADR-0057](../../docs/adr/0057-workspace-dotenv-runtime-config.md)、[ADR-0058](../../docs/adr/0058-node-minimum-version.md)

## 日志与诊断

宿主持有任务日志文件的单一写入者；线程通过有界通道提交，Next 每进程写独立文件。查询端合并时间线，终端、文件级别独立。保留脱敏 cause 与错误分支、任务与请求身份；日志故障不翻转原业务分类或触发模型重发。[ADR-0068](../../docs/adr/0068-structured-log-ownership.md)

## 备份、恢复与空间维护

用 SQLite 一致性快照枚举需备份的内容实体；恢复在 dry-run 后验证哈希、独占和外键。敏感删除与普通保留清理按引用重检，单独排除密钥与凭据文件。维护按周期和空间阈值触发，写入保护覆盖业务连接；备份、checkpoint、VACUUM 位于事务外，失败保留原库。[ADR-0020](../../docs/adr/0020-sqlite-automatic-maintenance.md)
>
> 占用检查在短事务外遇到锁忙时返回只读的 `database_busy` 跳过摘要。该摘要不写回数据库、不推进周期时钟，由宿主以告警级别记录，并在内存中退避一个检查周期；持久到期时间保持不变。
