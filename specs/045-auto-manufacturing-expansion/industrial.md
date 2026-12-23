# 第二阶段 · 零一汽车、经纬恒润、节卡机器人和奥普特

## 接入边界

- [零一汽车](https://zeron.jobs.feishu.cn/campus/position/list)的校招和[社招](https://zeron.jobs.feishu.cn/social/position/list)都带实习，按官网职位性质分流。社招未提供稳定的职类字段，校招在全量证据充分时使用 `functionCategory` 并保留本地筛选。
- [经纬恒润](https://zhaopin.hirain.com/)指向 Moka 租户 jingweihengrun。同一渠道各入口共享访问间隔，按官网 UUID 合并，保留实际详情链接。按用工性质和招聘项目识别实习，职能类型保留用于本地分类。
- [节卡机器人](https://www.jaka.com/zh/position/)校招来自官网中文列表，正文、要求和编号随列表返回，保留列表链接。社招指向[北森](https://jaka.zhiye.com/social/jobs)，按官网 ClassificationOne 分类，实测编号 5 对应研发。
- [奥普特](https://www.optmv.com/join/society.html)社招在公司网站与大易分别发布不同岗位，两套编号分开。公司网站只使用同站详情链接。大易[校招](https://opt.hotjob.cn/SU6a8562191ad6db7cf8087df0/pb/school.html)和[社招](https://opt.hotjob.cn/SU6a8562191ad6db7cf8087df0/pb/social.html)核实 postTypeCode，研发类编号为 `0/1227/109903`。

所有入口保留本地筛选，不下推城市限制。仅对隔离库两轮全量同步成功的来源启用。

## 官网交叉核实

- 零一汽车社招站同时发布 123 条全职和 7 条实习。三条职位的官网详情也没有正文，职位描述和要求均显示 `--`，两轮均跳过。官网单列「太仓」时曾被识别为未知地点，补入国内地点词表后重新验收全部四个来源，每轮多保留 85 条，实习、校招、社招合计 160 条。
- 经纬恒润[实习站](https://app.mokahr.com/campus-recruitment/jingweihengrun/168293#/jobs)有 373 条实习及 1 条兼职。该兼职也在[校招站](https://app.mokahr.com/campus-recruitment/jingweihengrun/168294#/jobs)，归入校招一次。校招站 456 条包含 28 条实习，主站校招保留 428 条。AI 和博士专项已被覆盖，[机器人专项](https://app.mokahr.com/campus-recruitment/jingweihengrun/170270#/jobs)再补 2 条全职。
- 经纬恒润[社招站](https://app.mokahr.com/social-recruitment/jingweihengrun/171979#/jobs)有 1,890 条，[总站](https://app.mokahr.com/social-recruitment/jingweihengrun/168299#/jobs)有 382 条，其中独有 53 条。[海外站](https://app.mokahr.com/social-recruitment/jingweihengrun/170245#/jobs)有 38 条，其中独有 21 条。去重后共 1,964 条，海外站中有 3 条独有职位符合本地准入要求。
- 节卡中文官网 21 条校园职位都在列表内展开，链接相同，官网编号各自独立。北森仅社招有职位。奥普特大易和节卡均未核实到独立在招的实习入口。
- 奥普特公司站 21 张社招卡片中，“运控销售经理”指向百度首页，没有职位编号和正文。仅跳过该占位卡片，不跟随外链，其他异常链接按解析变化处理。该站没有权威总数，完整同步后仍禁用缺失推断。

## 2026-12-20 两轮真实同步

12 个来源的 24 次 Worker 同步均完整。每轮发现 3,060 条，过滤 54 条，跳过 3 条官网缺正文职位，存量 3,003 条。各企业库内官网编号均唯一，两轮共 6,006 条有效观察。第二轮没有新增、修订、异常隔离或下架。

| 来源 | 每轮发现 | 本地过滤 | 缺正文 | 首轮入库 | 次轮未变 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `zeron.intern` | 9 | 0 | 0 | 9 | 9 |
| `zeron.intern.social` | 7 | 0 | 1 | 6 | 6 |
| `zeron.campus` | 24 | 0 | 0 | 24 | 24 |
| `zeron.social` | 123 | 0 | 2 | 121 | 121 |
| `hirain.intern` | 373 | 8 | 0 | 365 | 365 |
| `hirain.campus` | 430 | 0 | 0 | 430 | 430 |
| `hirain.social` | 1,964 | 46 | 0 | 1,918 | 1,918 |
| `jaka.campus` | 21 | 0 | 0 | 21 | 21 |
| `jaka.social` | 39 | 0 | 0 | 39 | 39 |
| `opt.campus` | 14 | 0 | 0 | 14 | 14 |
| `opt.social` | 20 | 0 | 0 | 20 | 20 |
| `opt.social.dayee` | 36 | 0 | 0 | 36 | 36 |
