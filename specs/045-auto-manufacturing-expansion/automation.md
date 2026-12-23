# 第一阶段智能硬件与工业控制

## 官网分区设计

- [安克创新校招](https://anker-in.jobs.feishu.cn/campushirecn/position/list)与[社招](https://anker-in.jobs.feishu.cn/index/position/list)均有实习，按官网 `recruit_type` 区分，两个实习分区共享职位编号空间。校园门户在全量证据充分时按 `category` 筛选，社招门户保留全量。
- [库犸科技校招](https://mammotion.jobs.feishu.cn/campus_recruitment/position/list)按性质分流，博士项目仍属校招。[社招门户](https://mammotion.jobs.feishu.cn/social_recruitment/position/list)同时发布实习和全职，列表未提供招聘性质。核实官网请求的 `recruitment_id_list` 后，按来源显式声明实习 301、全职 101 两个互补分区。重放时使用同一匿名会话、原职位职能及限频。以未限制招聘性质的完整列表为基准，两个分区必须互斥并且并集等于原始职位 ID 集合，否则中断并保留下架保护。未声明该选项的飞书来源沿用原有流程。
- [柏楚电子](https://fscut.zhiye.com/)按北森官方栏目类别 3、2、1 分别接入实习、校招、社招，博士专项导航返回职位总表。实际 149 条记录中只有 18 条提供 `ClassificationOne`，`ClassificationTwo` 为城市，保留全量和本地筛选。

## 2026-12-20 真实同步

11 个来源均完成两轮全量同步，每轮覆盖完整，两轮记录逐条核对后无新增、修订、下架和隔离。首轮 1,156 条入库，各公司内的官网 ID 与详情链接均无重复。

| 物理来源 | 每轮发现 | 本地过滤 | 缺正文 | 首轮入库 | 次轮未变 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `anker.intern` | 255 | 18 | 0 | 237 | 237 |
| `anker.intern.social` | 1 | 0 | 0 | 1 | 1 |
| `anker.campus` | 224 | 50 | 0 | 174 | 174 |
| `anker.social` | 598 | 51 | 29 | 518 | 518 |
| `mammotion.intern` | 8 | 0 | 0 | 8 | 8 |
| `mammotion.intern.social` | 2 | 0 | 0 | 2 | 2 |
| `mammotion.campus` | 9 | 0 | 0 | 9 | 9 |
| `mammotion.social` | 60 | 2 | 0 | 58 | 58 |
| `fscut.intern` | 17 | 0 | 0 | 17 | 17 |
| `fscut.campus` | 44 | 0 | 0 | 44 | 44 |
| `fscut.social` | 88 | 0 | 0 | 88 | 88 |

安克社招缺少正文的记录中抽查两条，详情页的描述和要求均为占位符。库犸的 `functionCategory` 经校园和社招门户验证，研发技术类编号 7572480573705554203，实际分别返回 15 和 27 条。官网实习分区与全职分区共覆盖社招门户 62 条职位，已在新增异常保护后再次完成两轮。
