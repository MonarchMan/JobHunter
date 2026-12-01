# 026 第二批官网来源研究

下表记录五家公司官方入口、渠道边界及升级依据。支持状态及例外见 [官网支持矩阵](../../packages/recruitment/SUPPORT_MATRIX.md)。

| 公司 | 官方入口 | 结论与限制 |
| --- | --- | --- |
| 快手 | [社招](https://zhaopin.kuaishou.cn/#/official/social/)、[日常实习](https://zhaopin.kuaishou.cn/#/official/trainee/)、[校园](https://campus.kuaishou.cn/recruit/campus/e/#/campus/index/) | 校园实习与日常实习分别验证，合为一个实习逻辑渠道；应届校招与社招各自校验稳定身份及详情。 |
| 哔哩哔哩 | [社招](https://jobs.bilibili.com/social/positions)、[校园](https://jobs.bilibili.com/campus/positions) | 2026-11-03 补齐校园和实习。校园站按官方类别区分应届和实习，以独立列表、详情和归一化验证两个入口。 |
| 滴滴 | [国内招聘](https://talent.didiglobal.com/)、[实习](https://app.mokahr.com/apply/didiglobal/6222#/jobs)、[常规校招](https://campus.didiglobal.com/campus_apply/didiglobal/96064#/jobs) | 国内社招、实习及常规校招已接入。社招按 SWT-017 经确认列为 supported，官网短页仍产生 partial/invalid_page_boundary，禁止据此下架。未来精英是补充校招来源，缺真实详情，保留 experimental、默认关闭；国际站在范围外。 |
| 携程 | [社招](https://careers.ctrip.com/#/experienced/jobList?kind=1)、[实习](https://careers.ctrip.com/#/experienced/jobList?kind=3)、[应届](https://careers.ctrip.com/#/campus/jobList?kind=1) | 统一官网的三个入口分别验证。客服是社招筛选条件；集团其他品牌需另有入口证据。 |
| 米哈游 | [社招](https://jobs.mihoyo.com/#/position)、[校园](https://jobs.mihoyo.com/#/campus/position) | 根据官网招聘性质分出校园实习与应届。社招同时覆盖全职及第三方编制，保留真实雇佣性质。 |

复核同一物理入口的首页与末页、分页回显、稳定 ID、岗位深链和官方正文，再验证渠道归一化。合法空列表只能证明接口可用，详情仍须由真实岗位验证。
