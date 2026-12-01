# 002 SQLite 持久化设计

> 状态：Implemented

## 连接与迁移

common 管理 SQLite 连接、WAL、外键、锁等待与迁移执行器；各模块拥有自己的业务 Schema 和仓储，入口负责装配。普通打开只校验连接能力，新建库、实际升级或显式检查才执行全库校验。

## 查询与事务

独立用例共享短事务以保证当前职位、观察和事件原子写入。关键词按转义 LIKE 过滤；页码查询复用候选关系计算总数与结果，空页仍返回总数。评分排序及最低分筛选按 [ADR-0070](../../docs/adr/0070-page-bounded-job-scores.md) 组合。

## 文件与备份

备份通过 SQLite Online Backup API 先生成数据库快照，再打开该快照查询全部被引用 Artifact；只复制这份清单中的不可变文件并验证 SHA-256，因此在线写入发生在快照之后也不会破坏一致性。备份不需要暂停 Worker，但不能复制数据库快照之外的“当前目录全集”。

恢复必须在 preflight 中证明 CLI 之外的 Worker/Web 已停止且数据库可取得独占连接。恢复内容先写入新的临时 data root，验证 manifest、`integrity_check`、`foreign_key_check` 和文件哈希后再切换。Windows 无法原子替换非空目录时，先把当前 data root 重命名为带时间戳旧目录，再把临时目录改为正式目录；任一步失败都保留旧目录供显式回滚。

逻辑文件映射与实体去重遵循 [ADR-0012](../../docs/adr/0012-final-storage-convergence.md)。文件内容先写入受控目录，再提交引用；恢复前验证清单、哈希和外键。
