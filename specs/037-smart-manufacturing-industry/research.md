# 智能制造招聘来源核实（2026-12-01）

## 官方入口与协议

本轮通过官网导航、匿名页面及其公开请求核实来源，不依据搜索摘要生成地址。原始响应和一次性探测脚本留在忽略的 `var/research/manufacturing/`，测试夹具只保留合成数据。

| 公司       | 官方入口                                                 | 实际协议与分类依据                                                                                                                                                                       |
| ---------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 大疆       | `careers.dji.com/zh-CN`                                  | 官网跳转至 `apply.careers.dji.com` 的实习 168240、校园 143359、社会 170070 三个站点；匿名页面原生客户端调用 `/api/outer/ats-apply/website/jobs/v2`，offset/limit=30 分页，列表含完整正文 |
| 汇川技术   | `recruit.inovance.com`                                   | `/prod-portal-api/position/ad/search`，pageNum/pageSize=20；官方 recruitType 实习 5、校园 1、社会 2；adId 为稳定身份                                                                     |
| 海康机器人 | `job.hikrobotics.com`、`campushr.hikvision.com/school`   | 独立招聘门户 recruitType=1/3；集团校园门户 jobNature=应届生/实习生，限定 adNeedDept=海康机器人；两个门户的实习分别作为 required 来源                                                     |
| 埃斯顿     | 企业官网链接的 `estun1.zhiye.com`                        | 北森 `/api/Jobad/GetJobAdPageList`，PageIndex 从 0 开始，PageSize=20；CategoryId 社会 1、校园 2、实习 3；Duty/Require 为正文                                                             |
| 先导智能   | `leadintelligent.com/hire1` 链接的 `leadchina.zhiye.com` | 与埃斯顿复用北森公开协议，各公司独立身份、主机白名单与限流                                                                                                                               |
| 宇树科技   | `unitree.com/cn/position/`                               | `api.unitree.com/website/job/list?perPage=50&page=1`，code=100，data.count/items；字符串 ID 保留完整精度，duty/ability 为正文                                                            |

## 关键兼容点

1. 大疆公开 API 返回封装响应，通过官网自身匿名客户端读取，不提取密钥或复用用户会话。读取原始全部分页后排除 status=pause/closed；社招原始 450 条中 4 条暂停，实际在招 446 条。原始页计数与在招发现数分别保留。
2. 汇川所需 X-Portal-Id 来自公开静态资源，不是登录凭证。部分岗位 jobRequirement 为 null，只组合实际存在的职责和要求；两者均无内容仍报错，不回退为标题。
3. 海康校园查询表单必须使用 UTF-8 charset，否则中文公司筛选可能返回误导性的零结果。合并岗位先获取父详情，再读取 findIdMerge，验证 mergeRootId 和 jobNature，只保留仍开放的机器人分支。非合并岗位另查 findAdDeptsByPosition 验证主体。
4. 北森实习岗位使用社会招聘页面内的官方类别筛选，不构造不存在的 `/intern` 页面。
5. 宇树官网原始 type 可为 `1,2`，但未公开可核实的释义。首轮采用 mixed 来源和 null 职位分类；用户后续核验该 position 入口均为社招，现按入口统一归为 social，仍保留 officialRecruitmentType，不将原始数字解释为招聘类别。官网城市映射只确认 0571 为杭州市，未知编码不猜测地点。

## 验证范围

全量同步结果见 [验收记录](full-sync-2026-12-01.md)。海康指海康机器人，不扩大为海康威视集团所有职位；每家公司仍保留三个逻辑渠道。首轮接入 17 个物理来源，宇树北森补齐后为 20 个；首轮宇树的分类缺口不算作两个“成功但为空”的来源。

## 宇树入口复核与用户确认（2026-12-01）

后续核查发现宇树另有 `unitree.zhiye.com/jobs` 招聘站，公开分类为社会、校园、实习生招聘；上海交通大学就业平台的宇树校园招聘公告也指向该站。该站不是本轮已接入的官网 position 入口，不能把已配置来源的同步成功扩展为所有招聘入口完整覆盖。

用户实际核验 `https://www.unitree.com/cn/position/` 后，明确要求该渠道及其中未分类职位统一归为社招。本次以这一入口核验作为归类依据，仅更新 `unitree.social` 的元数据、规范化输出及存量职位；不修改北森类别、不新增来源，也不从“优秀应届生可放宽条件”等正文推断为校招。实习与校园逻辑渠道说明调整为北森来源尚未接入。

## 后续：宇树北森三类来源补齐（2026-12-01）

用户随后要求补齐北森来源。复核 `unitree.zhiye.com/social/jobs`、`unitree.zhiye.com/campus/jobs` 均返回宇树招聘官网，公开 `GetJobAdPageList` 接口按 Category=3/2/1 返回实习生招聘 13 条、校园招聘 36 条、社会招聘 39 条。官方 CategoryId 与可读 Category 一致；正式采集仍以 CategoryId 归类，不按标题或用工性质推断。

新增 `unitree.intern.beisen`、`unitree.campus.beisen`、`unitree.social.beisen` 三个独立 required 来源，复用埃斯顿、先导智能使用的北森适配器。三类来源分别遍历 1、2、2 页，完整发现 88 条广告并通过生产同步验收。官网 `unitree.social` 保留；两站身份体系不同，不能将跨站广告数相加后宣称为去重后的职位数量，也不覆盖或迁移原官网职位。
