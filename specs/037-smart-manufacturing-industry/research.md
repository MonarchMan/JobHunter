# 智能制造招聘来源核实（2026-12-01）

## 官方入口与分类依据

| 公司       | 官方入口                                                 | 实际协议与分类依据                                                                                                                                                                       |
| ---------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 大疆       | `careers.dji.com/zh-CN`                                  | 官网跳转至 `apply.careers.dji.com` 的实习 168240、校园 143359、社会 170070 三个站点；匿名页面原生客户端调用 `/api/outer/ats-apply/website/jobs/v2`，offset/limit=30 分页，列表含完整正文 |
| 汇川技术   | `recruit.inovance.com`                                   | `/prod-portal-api/position/ad/search`，pageNum/pageSize=20；官方 recruitType 实习 5、校园 1、社会 2；adId 为稳定身份                                                                     |
| 海康机器人 | `job.hikrobotics.com`、`campushr.hikvision.com/school`   | 独立招聘门户 recruitType=1/3；集团校园门户 jobNature=应届生/实习生，限定 adNeedDept=海康机器人；两个门户的实习分别作为 required 来源                                                     |
| 埃斯顿     | 企业官网链接的 `estun1.zhiye.com`                        | 北森 `/api/Jobad/GetJobAdPageList`，PageIndex 从 0 开始，PageSize=20；CategoryId 社会 1、校园 2、实习 3；Duty/Require 为正文                                                             |
| 先导智能   | `leadintelligent.com/hire1` 链接的 `leadchina.zhiye.com` | 与埃斯顿复用北森公开协议，各公司独立身份、主机白名单与限流                                                                                                                               |
| 宇树科技   | `unitree.com/cn/position/`                               | `api.unitree.com/website/job/list?perPage=50&page=1`，code=100，data.count/items；字符串 ID 保留完整精度，duty/ability 为正文                                                            |

## 边界与缺口

- 大疆在完整读取原始分页后排除暂停或关闭岗位；汇川允许职责与要求其一缺省，合并正文须非空。
- 海康校园按公司、招聘类别和开放分支核验，实习逻辑渠道包含校园和社会两个物理入口。北森实习使用官网实际类别筛选。
- 宇树官网 position 入口已核实归社招。保留未公开释义的原始类别编码；已确认的城市编码 0571 对应杭州。北森站另有实习、校园及社会入口，已分别独立接入。

六家合计 20 个已接入物理来源，逐来源覆盖、首轮失败与宇树复核结果见 [全量验收报告](full-sync-2026-12-01.md)。

## 后续：宇树北森三类来源补齐（2026-12-01）

用户随后要求补齐北森来源。复核 `unitree.zhiye.com/social/jobs`、`unitree.zhiye.com/campus/jobs` 均返回宇树招聘官网，公开 `GetJobAdPageList` 接口按 Category=3/2/1 返回实习生招聘 13 条、校园招聘 36 条、社会招聘 39 条。官方 CategoryId 与可读 Category 一致；正式采集仍以 CategoryId 归类，不按标题或用工性质推断。

新增 `unitree.intern.beisen`、`unitree.campus.beisen`、`unitree.social.beisen` 三个独立 required 来源，复用埃斯顿、先导智能使用的北森适配器。三类来源分别遍历 1、2、2 页，完整发现 88 条广告并通过生产同步验收。官网 `unitree.social` 保留；两站身份体系不同，不能将跨站广告数相加后宣称为去重后的职位数量，也不覆盖或迁移原官网职位。
