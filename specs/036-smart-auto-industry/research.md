# 智能汽车来源接入记录

验证日期：2026-11-30。均通过公开匿名官网或正常 Edge 浏览器访问，不使用账号、不模拟投递，不将真实职位正文存入测试夹具。

## 支持范围

六家公司各三个逻辑渠道，共 18 个物理来源和适配器。当前标为 `experimental`，渠道与来源默认关闭；初始完成有界采样，随后按用户授权执行了 [全量在线验收](full-sync-2026-11-30.md)，发现部分渠道仍有解析与覆盖问题，因此不升级 supported。小米与华为未加入此包。

| 公司 | 官方入口与协议 | 已验证事项与限制 |
| --- | --- | --- |
| 比亚迪 | `job.byd.com/portal/pc`，`position/queryList` / `queryDetail` 与 `schoolPortal/queryPositionList` / `queryPosition` | 三渠道列表、独立详情及归一化通过。社招 pageNum 是记录偏移量（0、20），不是页码。校园届次从 postEntryConfig/list 动态取得；一个公开职位的多个方向合并保留。官网 hash 查询使用公开 AES 路由序列化，必须保留原始 Base64，不能按普通 query 重编码。 |
| 蔚来 | `nio.jobs.feishu.cn/campus/position/list`、`index/position/list` | 校园列表同时包含实习和正式校招，按 recruit_type 分类；社招同样按记录筛选。首页/中间/末页样本有完整描述、要求和城市。 |
| 小鹏 | `xiaopeng.jobs.feishu.cn/campus/position/list`、`index/position/list` | 三渠道有界样本通过；部分岗位没有独立 requirement，描述字段是其官方全文。不能要求两个字段都非空，更不能补造要求。 |
| 理想 | `www.lixiang.com/employ/campus/list.html`、`social/list.html`；`api-web.lixiang.com/.../recruit` | school/job-page 与 social/job-page，详情 job/detail。三渠道通过；校招列表混有实习，按 hire_mode/job_mode 筛选，HTML 职责要求转纯文本。 |
| Momenta | `momenta.jobs.feishu.cn/intern/position/list`、`campus/position/list`、`talent/position/list` | 三独立门户通过。校园部分记录没有 recruit_type，使用已核实的校园门户归属；社招存在正文与要求都为空的公开记录，其详情页面也仅显示“--”，跳过并设置 partial/missing_official_body，禁止可靠缺失推断。 |
| 地平线 | `wecruit.hotjob.cn`，校园 SU6409ef49bef57c635fd390a6，社招 SU64819a4f2f9d2433ba8b043a | listPosition + listPositionDetail 三渠道通过；intern=12、campus=1、social=2。详情深链为 posDetail.html。官方套件也发布地瓜机器人岗位，在部门与正文保留真实招聘主体。 |

## 验证方法

初始 HTTP 采样使用生产适配器采集前两页并取得一条完整详情，检查分页回显、去重、渠道与正文。比亚迪实习当时仅两条，实际完整；其余按预算停止，报告 partial。飞书初始采样使用生产浏览器采集首页/中间/末页，后续分页每次间隔至少 5 秒、容量 100，整轮预算 5 分钟；后经用户要求将 HTTP 与浏览器后续分页统一调整为每秒一次。采样不是全量覆盖证明，不能据此升级 supported。

比亚迪社招采样发现偏移量错误后已修正，复测两页 40 个不同 ID；官网路由规范化的编码破坏另以固定链接回归。真实验证只输出公开职位 ID、标题、正文长度与覆盖诊断，不修改用户资料、不执行模型评分。临时研究脚本置于忽略的 var/research，不纳入版本管理。

## 首轮验收后的四项修复

- 理想：2026-11-30 官网公开详情返回 `job_mode=301, job_mode_name=实习, hire_mode=1`（公开 ID 12686、18583），据官方名称将 301 归为实习，不按标题猜测、不归为正式社招。职责和要求分别转纯文本后合并非空段落，合并后无正文仍拒绝。
- 地平线：响应中的正整数 pageSize 决定末页容量；允许首响应与请求容量不同，同轮容量变化或行数越界仍失败。合成测试覆盖 5、12、15 三种容量。
- 蔚来实习：串行合并校园、社会两个门户，按职位 ID 去重，保留原详情入口；部分覆盖与异常向上传递，只有两个入口均完整且可靠才可推断缺失。
- 地区：补充按省级区划组织的城市及自治州简称词表；保留未知地点与海外优先排除规则，不更改历史职位。

在线只读复核使用生产适配器、每秒一次限流，不入库、不触发模型：理想社招 81 页、794 个唯一职位（原始列表 807 条，招聘类型筛选后为 794），此前 4 个空独立要求字段详情均解析成功；地平线社招 23 页、271 个唯一职位，本次响应容量 12，抽查 3 条详情通过；蔚来实习 27 页、834 个唯一职位，其中社会门户补齐 161 条，归一化后 833 条地点判定为国内。三者均到达末页、报告 complete，无重复 ID。

在线复核仅全量读取列表，理想与地平线详情为上述定向抽查，不声称本轮已重新验证全部详情或生产入库。地区入库由临时数据库的集成测试验证；既有运行库保留原状，后续同步使用新规则。
