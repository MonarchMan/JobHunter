# 人工智能官网核实与验收

2026-12-19 对以下 15 家企业的 44 个物理来源逐个执行两轮真实 Worker 同步。每轮合计写入或保留 1,934 条来源内职位记录，首末轮各来源行数一致，均完整结束。每个来源内官方 ID 唯一，入库职位均有正文、原始详情链接和对应招聘主体。下列数字为每轮经过本地过滤后的入库数，双入口实习依次列出校园、社招门户，横线表示未核实到可独立分流的来源。

- [百川智能校招](https://cq6qe6bvfr6.jobs.feishu.cn/646926/position/list)与[社招](https://cq6qe6bvfr6.jobs.feishu.cn/baichuanzhaopin/position/list)，实习 11、校招 5、社招 24。源点计划按官方性质区分。
- [无问芯穹校招](https://infinigence.jobs.feishu.cn/088717/position/list)与[社招](https://infinigence.jobs.feishu.cn/infinigence/position/list)，实习 9、校招 8、社招 40。
- [面壁智能校招](https://modelbest.jobs.feishu.cn/campus/position/list)与[社招](https://modelbest.jobs.feishu.cn/career/position/list)，实习 40、校招 2、社招 81。
- [MiniMax 校招](https://vrfi1sk8a0.jobs.feishu.cn/379481/position/list)与[社招](https://vrfi1sk8a0.jobs.feishu.cn/index/position/list)，实习 81 + 6、校招 36、社招 190。
- [深势科技校招](https://dptechnology.jobs.feishu.cn/305722/position/list)与[社招](https://dptechnology.jobs.feishu.cn/index/position/list)，实习 24 + 84、校招 3、社招 127。
- [商汤科技校招](https://hr-jobs.sensetime.com/edu/position/list)与[社招](https://hr-jobs.sensetime.com/exp/position/list)，实习 70、校招 73、社招 95。
- [零一万物](https://01ai.jobs.feishu.cn/index/position/list)，实习 6、校招 —、社招 52。
- [月之暗面校招](https://app.mokahr.com/campus-recruitment/moonshot/148507/#/jobs)与[社招](https://app.mokahr.com/social-recruitment/moonshot/148506/#/jobs)，实习 55 + 0、校招 13、社招 79。社招门户的职位性质筛选包括实习，本次核对该门户 117 条职位均非实习。
- [阶跃星辰校招](https://app.mokahr.com/campus-recruitment/step/94905/#/jobs)与[社招](https://app.mokahr.com/social-recruitment/step/94904/#/jobs)，实习 42 + 6、校招 83、社招 338。
- [深度求索](https://talent.deepseek.com/)指向[署名 DeepSeek 的独立分区](https://app.mokahr.com/social-recruitment/high-flyer/140576/#/jobs)，实习 24、校招 —、社招 35。两渠道有 23 个相同 ID，正文的岗位类别或招聘方向明确兼收实习和全职，按两个独立招聘类型保留。
- [智谱](https://www.zhipuai.cn/zh/joinus)指向[校招](https://app.mokahr.com/campus-recruitment/zphz/148984/#/jobs)与[社招](https://app.mokahr.com/social-recruitment/zphz/148983/#/jobs)，实习 3 + 9、校招 3、社招 57。筛选项「其他」在卡片中写作「其它」，补充字段映射后校招与实习重新通过两轮。
- [爱诗科技](https://aishiai.com/careers)的[职位列表](https://aisphere.jobs.feishu.cn/join/position/list)，实习 6、校招 —、社招 29。
- [生数科技校招](https://shengshu.jobs.feishu.cn/692892/position/list)与[社招](https://shengshu.jobs.feishu.cn/index/position/list)，实习 13、校招 0、社招 59。校园门户由官网导航明确指向，列表接口为有效空列表。
- [深言科技校招](https://deeplang.jobs.feishu.cn/913608/position/list)与[社招](https://deeplang.jobs.feishu.cn/index/position/list)，实习 —、校招 1、社招 3。
- [出门问问](https://mobvoi.jobs.feishu.cn/index/position/list)，实习 —、校招 —、社招 9。

## 分类与数据边界

飞书由官网职位性质明确区分校园实习、社招实习、校园正式与社招正式。Moka 展开正文和独立详情抽样一致后复用，缺正文或折叠多地时回查详情。若标题栏和正文均无明确工作地点则保留缺失事实。深度求索 IDC 数据中心岗位的卡片只显示三个地点及「等4个地点」，回查详情确认还有宁夏中卫。五个双入口实习渠道的已入库职位 ID 在同一企业的两个门户间均无交集。

无问芯穹的推理优化、深度求索的预训练研究员、后训练研究员与训练框架工程师，以及智谱的数据基础设施岗位用于核实模型训练、推理与基础设施方向。面壁的智能体 QA 和百川的医疗 AI 售前岗位不能因业务涉及模型直接归为算法研发。

硅基流动本轮只核实到表单及校招公告，云从的公开列表仍为早期职位，未作为已验收来源。此清单不代表对所有人工智能企业的完整覆盖。
