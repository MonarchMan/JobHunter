# 半导体官网接入核验

核验日期：2026-12-02。仅使用匿名公开页面和请求，不登录、不投递。

## 中芯国际

- 官网招贤纳士：<https://www.smics.com/site/human>，链接到中芯国际北森门户。
- 校园列表：<https://smics.zhiye.com/campus>；社会列表：<https://smics.zhiye.com/social>。
- 独立实习列表：<https://smics.zhiye.com/intern>，页面明确标为「实习生招聘」，当前有 6 条记录。
- 门户使用旧版 HTML 模板，不能直接套用新版 `GetJobAdPageList` JSON 协议；该 API 实际返回 Not Found HTML，即便 HTTP 状态为 200。
- 校园和社会模板使用 `.zwm` 列表、`.page.pt50` 页码；`PageIndex` 从 1 起。实习模板使用 `table.jobsTable`、`div.pager`。注释中的演示职位不属于有效列表。
- 校园/社会详情分别为 `/campusxq?jobId={id}`、`/socialxq?jobId={id}`。实习 `/zpdetail/{id}` 提供 `#v` 类别及固定站内跳转，最终详情可能使用 overseas、social 或 campus 模板。解析不执行脚本，并核对相同数字身份。
- `.xqm` 两个正文区分别提供职责和要求；`.xqt` 提供用工、地点和教育要求。英文模板使用 Job type、Location、Education、Job category。申请知情同意书及页脚不属于职位正文。

### 招聘类型边界

1. 明确的「工作类型 / Job type = 实习」优先于列表分区，不能把社会列表中的实习误标为社招。
2. 校园/社会分区的用工字段可能为空，分区仍提供招聘类型依据，空用工保留未知，不补造全职。
3. 实习列表的历史职位可能跳转到社会模板，例如 `390591525`；最终详情仍明确为实习，不能仅根据跳转路由排除。
4. 社会列表中的 `390757216` 详情明确为实习；保留其社会入口来源与原详情链接，归一化招聘类型为实习，并记录字段证据。不按标题或学历推测招聘类型。

## 长江存储

- 官网加入我们：<https://www.ymtc.com/cn/joinus.html>，链接到 <https://ymtc.zhiye.com/social/jobs> 和 <https://ymtc.zhiye.com/campus/jobs>。
- 门户 `BSGlobal.Pages` 明确声明 Intern、InternList、InternDetail，实习类别不是未经核实的占位渠道。
- 复用已有北森适配器，匿名 POST `/api/Jobad/GetJobAdPageList`；CategoryId=3/2/1 分别为实习、校招、社招，页码从 0 起。
- 保留官方 UUID、Duty、Require 和元数据。实习类别当前返回有效成功响应、Count=0、Data=[]，按完整空列表验收。
- 每页 20 条；社招 600 条恰为 30 个满页，额外读取第 31 个空页确认结束，而非只凭 Count 提前停止。

## 媒体

- 中芯国际 Logo 来自官方招聘门户静态资源；长江存储 Logo 来自官网页头，不使用招聘横幅或 WAF 返回的 HTML。
- 两家 Logo 和原创芯片 SVG 作为插件本地资源提供，名称与别名共享内容哈希地址。桌面与窄屏均由实际浏览器确认可解码。
- 真实 HTML、响应、验收数据库与一次性操作留在忽略的 `var/research/semiconductor/`，测试夹具只使用合成内容。

## 第二批官网入口与分类

| 公司 | 已核实入口 / 协议 | 分类依据与边界 |
| --- | --- | --- |
| 华虹集团 | `app.mokahr.com/campus-recruitment/huahong/78009#/jobs`，Moka | 官方校园入口；集团官网社会招聘栏目为空，成员企业社会招聘及独立实习入口尚未核实，不声称集团全部覆盖。 |
| 中微公司 | Moka 实习站 `146254`、校园站 `4362`、社会站 `28371` | 实习项目与独立分区提供类别，正文优先列表，缺正文查同 ID 官方详情。 |
| 长电科技 | `www.jcetglobal.com/site/careers` 嵌入 `career15.sapsf.cn/career?company=JCET&career_ns=job_listing_summary` | 用户确认官网内嵌的 SAP 通用入口全部为社招。前程无忧独立校招专题已停止采集；未核实官网校招或实习入口。 |
| 紫光展锐 | `wecruit.hotjob.cn`，大易校园套件 `SU629649680dcad452299568a2`、社会套件 `SU650d409e6202cc7d7a295264` | 官方 `recruitType=12/1/2` 对应实习/校园/社会，不按标题或 `workTypeStr` 猜测。 |
| 豪威集团 | `ovt-omnivision.zhiye.com/social/jobs`、`campus/jobs`，北森 | 官方 `CategoryId=3/2/1` 对应实习/校园/社会；本次范围为集团官网指向的国内门户，不混入海外 Jobvite。 |
| 澜起科技 | `www.montage-tech.com/cn/Open_Positions` | 官网完整 `jobData` 数组 `4/5` 对应社会/校园；前端分页只是切片。校园当前为空，独立实习未核实。 |
| 海光信息 | `app.mokahr.com/social-recruitment/hygon/169938#/jobs`；`app.mokahr.com/campus-recruitment/hygon/169939#/jobs`，Moka | 社会招聘与 2027 校招站独立；校招站公开在招列表与岗位详情。校招站的「职位性质 → 实习」筛选本次无匹配，不据此推断其他实习入口不存在。 |
| 寒武纪 | `app.mokahr.com/campus-recruitment/cambricon/44201#/jobs`、`apply/cambricon/1113#/jobs`，Moka | 校园集合依官方 commitment、项目分类分流实习/校园；独立社会站保留官方类别。 |

### 海光校招补接验收

2026-12-02，在隔离数据库备份中使用半导体行业运行时与生产同步服务执行 `hygon.campus`。官网列表共 1 页、18 个不同的在招校招职位，18 个均有正文。沿用现有入库筛选规则，入库 17 个，另 1 个因地区未知跳过；无缺正文、重复或隔离，覆盖为 `complete`，设置未变，SQLite 完整性与外键检查通过。补接海光校招并撤下长电校招采集后，半导体包共有 24 个可执行物理来源，另留 1 条停采的历史来源记录。

### 协议校验

- Moka 在同一匿名浏览器会话使用正常官网客户端分页，固定公开模块和站点白名单，不提取密钥或复用用户会话。先验证原始集合总数、唯一 ID、连续页号和终页，再分流招聘类别。
- 大易复用共享适配器，按官网回显的页容量分页；地点兼容 `workPlaceStr` 与 `workPlaceList[].name`，正文允许职责与要求合并在一个官方字段中，但不允许两者均空。
- 长电 SAP 匿名客户端每页 150 条，列表总数、页号与唯一身份均校验；详情仅使用数字 ID，不携带职位密钥。兼容大小写 HTML 标签，仅取主要职责、任职资格或英文对应章节，排除人才理念和无歧视模板。
- 澜起的内嵌数据使用有限字面量解析，不执行官网 JavaScript；两类数组必须实际存在，才允许认定零岗位。

### 缺正文决定

用户允许第二批公司官方详情核实后仍无正文的岗位保留已见 ID、跳过入库并明确报告 `missing_official_body`。既有岗位保留观察语义，不创建空正文占位职位；覆盖状态保持 partial，禁止据此关闭未见岗位。分页、身份、协议与网络失败不在此例外内。准确数量及验收记录见第二批全量汇总。
