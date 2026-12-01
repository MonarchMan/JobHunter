# 智能汽车来源接入记录

验证日期：2026-11-30。均通过公开匿名官网或正常 Edge 浏览器访问，不使用账号、不模拟投递，不将真实职位正文存入测试夹具。

## 支持范围

六家公司各三个逻辑渠道，共 18 个逻辑渠道、19 个物理来源和适配器（2026-12-01 新增理想社会门户实习来源）。最初 18 个来源的首轮结果及后续复核见 [专项验收报告](full-sync-2026-11-30.md)。修复渠道覆盖并复验后，19 个来源转为 `supported`，按系统当前招聘类型启用对应渠道。小米与华为未加入此包。

| 公司 | 官方入口与协议 | 已验证事项与限制 |
| --- | --- | --- |
| 比亚迪 | `job.byd.com/portal/pc`，`position/queryList` / `queryDetail` 与 `schoolPortal/queryPositionList` / `queryPosition` | 三渠道列表、独立详情及归一化通过。社招 pageNum 是记录偏移量（0、20），不是页码。校园届次从 postEntryConfig/list 动态取得；一个公开职位的多个方向合并保留。官网 hash 查询使用公开 AES 路由序列化，必须保留原始 Base64，不能按普通 query 重编码。 |
| 蔚来 | `nio.jobs.feishu.cn/campus/position/list`、`index/position/list` | 校园列表同时包含实习和正式校招，按 recruit_type 分类；社招同样按记录筛选。首页/中间/末页样本有完整描述、要求和城市。 |
| 小鹏 | `xiaopeng.jobs.feishu.cn/campus/position/list`、`index/position/list` | 三渠道有界样本通过；部分岗位没有独立 requirement，描述字段是其官方全文。不能要求两个字段都非空，更不能补造要求。 |
| 理想 | `www.lixiang.com/employ/campus/list.html`、`social/list.html`；`api-web.lixiang.com/.../recruit` | school/job-page 与 social/job-page，详情 job/detail。三渠道通过；校招列表混有实习，按 hire_mode/job_mode 筛选，HTML 职责要求转纯文本。 |
| Momenta | `momenta.jobs.feishu.cn/intern/position/list`、`campus/position/list`、`talent/position/list` | 三独立门户通过。校园部分记录没有 recruit_type，使用已核实的校园门户归属；社招存在正文与要求都为空的公开记录，其详情页面也仅显示“--”，跳过并设置 partial/missing_official_body，禁止可靠缺失推断。 |
| 地平线 | `wecruit.hotjob.cn`，校园 SU6409ef49bef57c635fd390a6，社招 SU64819a4f2f9d2433ba8b043a | listPosition + listPositionDetail 三渠道通过；intern=12、campus=1、social=2。详情深链为 posDetail.html。官方套件也发布地瓜机器人岗位，在部门与正文保留真实招聘主体。 |

## Momenta 校招跨门户补齐

校园门户与实习门户均发布应届职位。按稳定职位 ID 合并并保留各自的详情入口。校园门户的无类别记录可按已核实的门户归属回退；实习门户仅纳入官方明确标为校招的记录。

## 跨门户与覆盖判定

- 蔚来实习须读取校园及社会两个门户；任一入口不完整时停止缺失推断。理想实习的校园及社会门户各是一个 required 物理来源，社会门户按官方类型筛出实习。
- 飞书门户按目标渠道归属空正文；其他渠道的空正文不影响本渠道。重复身份、未知类型、总数变化、翻页中断仍按原始门户记录判定。
- 理想按官方实习类型解释 301，详情合并非空职责与要求。地平线以响应回显的实际页容量判断边界，同轮容量须一致。
