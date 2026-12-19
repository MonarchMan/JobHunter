# 具身智能企业招聘入口

2026-12-19 以隔离库逐来源运行两次 Worker。下表为各轮写入后库中实际职位数，两轮一致，34 个新增来源共 2,172 个职位，另有宇树科技 4 个共享来源共 115 条。全部完成覆盖，职位编号无重复，招聘主体、渠道、原始链接及正文检查通过。「—」表示未接入自动同步，不代表官网没有岗位。

| 企业与官网 | 实习 | 校招 | 社招 | 分类依据 |
| --- | ---: | ---: | ---: | --- |
| [宇树科技](https://unitree.zhiye.com/) | 13 | 36 | 39 + 27 | 复用智能制造已有来源，社招分别由北森和[企业官网](https://www.unitree.com/cn/position/)提供 |
| [智元机器人](https://agirobot.jobs.feishu.cn/) | 213 | 348 | 513 | 实习、应届、社招分区分别为 internrecruitment、campusrecruitment、socialrecruitment |
| [优必选科技](https://ubtrobot.zhiye.com/) | 13 | 70 | 32 | 北森独立栏目与 CategoryId 3、2、1 对应 |
| [星动纪元](https://k0fqxcszc9.jobs.feishu.cn/index/position/list) | — | — | 19 | 仅核实社招官网 |
| [千寻智能](https://nwd4iy9rd2s.jobs.feishu.cn/) | 23 | 31 | 55 | campusofSpiritAI 按 202、201 分流，index 为社招 |
| [智平方](https://ai2robotics.jobs.feishu.cn/) | — | 29 | 35 | 094992 校招，index 社招。521630 为临时领袖计划，核验时无岗位 |
| [自变量机器人](https://x2-robot.jobs.feishu.cn/) | 53 | 32 | 204 | index 社招。912130 混合门户按官网职位所属项目分流 |
| [星猿哲科技](https://xyzrobotics.jobs.feishu.cn/) | 2 | 6 | 22 | 2026 路径当前包含新一届职位，按官方性质分流。recruitment 社招 |
| [众擎机器人](https://dx3a2bminsq.jobs.feishu.cn/) | 6 | 9 | 47 | 934647 按实习、正式分流，index 社招 |
| [它石智航](https://tarsrobot.jobs.feishu.cn/) | 19 | 20 | 102 | 021343 按实习、正式分流，index 社招 |
| [Dyna Robotics](https://dynarobotics.jobs.feishu.cn/index/position/list) | — | — | 27 | 仅核实中文社招官网 |
| [极佳科技](https://gigaai0118.jobs.feishu.cn/index/position/list) | — | — | 73 | 仅核实社招官网 |
| [银河通用机器人](https://app.mokahr.com/campus-recruitment/yinhetongyong/165930/#/jobs) | 14 | 32 | 69 | Moka 165930 按职位性质分流，165929 社招。飞书租户自称草稿，未采纳 |
| [傅利叶集团](https://app.mokahr.com/campus-recruitment/fftai/147078/#/jobs) | 9 | 15 | 11 | Moka 147078 按职位性质分流，126181 社招 |
| [云深处科技](https://www.deeprobotics.cn/join_us.html) | — | 13 | 6 | 官网表单 POST 指定 campus 或 society，对照独立详情的规范链接及面包屑 |

云深处两个栏目本次均完整返回，官网未给出总数。同步保留已见职位，不根据缺失推断下架。若出现此前没有的分页控件，停止并报告页面结构变化。

自变量校园入口首页筛选项只列出「实习生招聘」「27届校园招聘」。首测在第 4 页第 6 条发现未识别的「暑期实习招聘」，核对 9 页后另找到「26届校园招聘」。按这四个官方项目名分流后通过两轮复测。实习发现 54 条，其中一条官网缺正文，按既有规则保留发现记录但不写入新职位。

星动纪元的遥操作系统、灵巧手强化学习岗位涉及实时控制与仿真迁移。优必选的运动控制实习和智元的机器人运控涉及跟踪、规划及实机部署。智平方、众擎和云深处的具身算法、VLA 与导航岗位涉及视觉、语言和动作建模。区分测试、产品、售后和算法研发时以岗位职责为准。

松延动力暂未核实可持续读取的官网职位列表，不纳入本次自动同步。
