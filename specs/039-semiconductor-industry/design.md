# 039 半导体行业包设计

> 状态：Implemented

## 目录与装配

沿用 `IndustrySourcePackage` 与 `IndustrySourceRuntime`，在 `sources/companies/smic`、`sources/companies/ymtc` 中声明公司、逻辑渠道、稳定来源及协议实现。`semiconductor` 纯清单加入默认行业选择，运行时加入同一宿主装配。公司名展示为中芯国际、长江存储，行业名统一为半导体。

## 官方协议

中芯国际官网招贤纳士链接指向 `smics.zhiye.com` 的旧版 HTML 门户，社会与校园列表分别为 `/social`、`/campus`，分页参数 `PageIndex` 从 1 开始，详情使用官方数字 `jobId`。公司专属适配器解析公开列表及详情，复用现有必需详情和同步生命周期；列表、分页与详情须校验页面结构与身份，忽略注释中的演示条目。

独立 `/intern` 门户明确标为实习生招聘，列表使用 `jobsTable`，详情链接 `/zpdetail/{id}` 返回带有官方类别的跳转页。只读取该页声明的类别和固定站内详情路由，不执行脚本；随后获取正文，保留原官方链接。校园和社会门户使用 `zwm` 列表与显式页码，按下一页和末页证据停止，不把末页总数估计为实际职位总数。

详情元数据兼容中文及英文标签。校园/社会分区的空用工字段保留未知，不凭标题或学历补造全职或校招。官网社会列表存在明确标为实习的岗位，详情用工类型「实习」优先于列表分区；保留原来源链接并记录分类证据。实习入口的历史职位可能跳转到社会模板，只有最终详情明确确认实习才归入实习。

长江存储官网加入我们链接指向 `ymtc.zhiye.com`，复用北森 `GetJobAdPageList` 公开协议和现有适配器，按官方 CategoryId=3/2/1 归类，保留官方 UUID。门户配置明确声明 Intern/InternList/InternDetail 分区；实习使用社会列表的 Category=3 筛选，当前有效响应为零职位，仍按正常分页边界验收。

## 全量验收

两家公司分别串行采集各渠道，使用生产限流与同步用例。原始列表与详情只保存在 `var/research/semiconductor/`，测试使用合成 HTML/JSON。新来源通过全量验收后标记 supported。既有资料、渠道开关与计划保持不变；不新增共享模块依赖或数据库结构。

## 媒体

行业图标和两家公司官网 Logo 位于 `sources/catalog/industries/semiconductor/media/`，通过现有媒体清单提供给客户端。
