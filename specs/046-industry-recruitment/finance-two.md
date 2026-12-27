# 第二阶段银联、嘉实与招商证券验收

三家企业的 10 个自动来源在隔离库分别完成两轮同步。每轮发现 306 条，按本地规则过滤 10 条，首轮入库 296 条，次轮全部保留。各来源覆盖完整，无隔离、缺正文、修订、下架或重复入库。表中为每轮的「发现数 / 入库数」。

| 企业 | 实习 | 校招 | 社招 |
| --- | ---: | ---: | ---: |
| 中国银联 | 0 / 0 | 0 / 0 | 0 / 0 |
| 嘉实基金 | 5 / 3 | 19 / 18 | 51 / 44 |
| 招商证券 | 50 / 50 | 22 / 22 | 159 / 159 |

## 来源核对

- 中国银联[实习](https://join.unionpay.com/SU6551ec6e4c45f74c9a423549/pb/interns.html)、[校招](https://join.unionpay.com/SU6551ec6e4c45f74c9a423549/pb/school.html)、[社招](https://join.unionpay.com/SU6551ec6e4c45f74c9a423549/pb/social.html)三处招聘页面均明确显示暂无职位，公开接口也均返回有效空列表。空分区验证了列表和翻页终止，暂时没有线上详情样本。子公司公示和博士后公告未计入职位。
- [嘉实基金官网](https://www.jsfund.cn/main/AboutHarvest/JoinUs/index.shtml)分别链接到[日常实习](https://app.mokahr.com/campus-recruitment/jsfund/44330#/jobs)、[校招](https://app.mokahr.com/campus-recruitment/jsfund/43906#/jobs)、[社招](https://app.mokahr.com/social-recruitment/jsfund/44123#/jobs)。实习专站 3 条全部归入实习，社招站按性质分出 2 条实习。校招站按官网编号单独请求，科技类 77889、基金营销类 65719、投研类 65716 分别返回 4、7、8 条，覆盖全部 19 条。其余两站缺少列表职能编号，保留全量查询。
- [招商证券招聘门户](https://wecruit.hotjob.cn/SU629dbc0c0dcad452299bc0f7/pb/index.html)同时发布集团及下属单位职位。核对职位编号、组织路径及招聘类别后使用列表主体，组织编码 0 表示总部。结构化地点仅为「全部地区」时查找正文的「实习地点」或「工作地点」行，共补齐 19 条。列表缺少职类编号，按官网实际页长读取。

以同一企业的官方职位编号和详情链接核对，296 条记录均无重复。招商证券的「2026博士后研究人员招聘」在校招和社招中同名同正文，关联编号 `externalKey` 相同，但两次发布的 `postId` 和详情链接不同，按各自渠道保留。

本地标识来自[中国银联](https://cn.unionpay.com/upowhtml/cn/resources/images/header/homepage-logo.png)、[嘉实基金](https://www.jsfund.cn/ws/addimages/logo.svg)官网和[招商证券招聘门户](https://wecruit-cdn.hotjob.cn/files/oline/7c3b189f-e437-4bc2-ba8d-f46f12966b03.png)。
