# 第二阶段半导体验收

兆易创新与中科飞测共 6 个自动来源，在同一隔离库各完成两轮完整同步。每轮发现 296 条，按本地规则过滤 15 条，跳过官网缺正文的 1 条。首轮入库 280 条，次轮全部未变，无新增、修订、隔离或下架。按公司和官方编号合并后为 279 个职位，渠道内未出现重复编号。

表内为每轮的「发现数 / 入库数」。未通过自动采集验收的入口只保留有期限的网页链接，不按零条通过计算。

| 企业 | 实习 | 校招 | 社招 |
| --- | ---: | ---: | ---: |
| 兆易创新 | 3 / 1 | 0 / 0 | 129 / 117 |
| 乐鑫科技 | 官网链接 | 官网链接 | 官网链接 |
| 中科飞测 | 2 / 2 | 88 / 88 | 74 / 72 |
| 英伟达 | 招聘公告 | 官网链接 | 官网链接 |

## 来源核对

- [兆易创新](https://www.gigadevice.com.cn/about/career)的[校园站](https://app.mokahr.com/campus-recruitment/gigadevice/92215#/jobs)两轮均明确为空。[社会招聘站](https://app.mokahr.com/social-recruitment/gigadevice/100227#/jobs)原始 135 条，剔除 2 条已暂停、1 条已关闭。官网标为「全职」的 3 条实习生按明确职称分流。两轮各有 14 条未通过本地规则。按官网职能核对研发类 14 条、其它类 113 条的编号集合，保留其它类以覆盖未细分的岗位。
- [乐鑫科技](https://www.espressif.com/zh-hans/join-us/job-search)官网分为实习、校园和社会招聘，匿名浏览器能看到部分列表，后续请求出现 HTTP 405 和人机验证，停止采集。未核实可替代的官方列表，三类入口仅供手动查看。
- [中科飞测](https://job.skyverse.cn/)的[实习](https://job.skyverse.cn/req/intern-list/?page=1)、[校招](https://job.skyverse.cn/req/campus-list/?page=1)、[社招](https://job.skyverse.cn/req/social-list/?page=1)按官网页码和下一页按钮核实覆盖，分别 1、5、4 页，不包含侧栏推荐。社招中[职位 222](https://job.skyverse.cn/req/details/?settingId=3&id=222)为新加坡职位，按本地规则过滤。[职位 174](https://job.skyverse.cn/req/details/?settingId=3&id=174)有有效申请编号但正文容器为空，按官网缺正文跳过。官网未公开可靠总数，不依据缺失记录推断下架。
- 中科飞测的「高级算法工程师」编号 121 同时在校招第 5 页和社招第 3 页正式发布。两处均标为北京全职，正文和主申请按钮编号一致，[校园入口](https://job.skyverse.cn/req/details/?settingId=4&id=121)和[社会入口](https://job.skyverse.cn/req/details/?settingId=3&id=121)的页尾申请链接分别保留栏目编号 4 和 3。按官网保留两个渠道，162 条渠道记录对应 161 个独立职位编号。
- [英伟达中国区](https://jobs.nvidia.com/careers?location=China)公开列表可见 183 条，连续读取详情时触发 HTTP 429。冷却超过 5 分钟后仅验证实习，间隔延长到 3 秒，首轮第 23 个详情请求仍触发 HTTP 429。Workday 申请站的公开列表同样要求访问验证，未完成两轮同步，停止自动接入。保留[社会招聘](https://jobs.nvidia.com/careers?location=China)、[大学招聘和早期人才计划](https://www.nvidia.cn/about-nvidia/careers/university-recruiting/)和[东华大学公开转发的 2027 春季实习公告](https://ejob.dhu.edu.cn/single/2026/10/29/2610291502239232077119111514160682210002.html)。公告原文的微信公众号链接要求验证。

## 本地图标

标识来自[兆易创新官网](https://www.gigadevice.com.cn/Public/Uploads/uploadfile/images/20220517/logo1-330.svg)、[乐鑫科技官方开源组织](https://github.com/espressif)、[中科飞测招聘门户](https://job.skyverse.cn/css/img/logo.png)与[英伟达招聘门户](https://jobs.nvidia.com/careers)。兆易创新保留白色原标并加深色衬底。
