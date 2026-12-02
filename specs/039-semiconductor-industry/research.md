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
