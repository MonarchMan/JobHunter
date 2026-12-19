# 设计与验收

> 状态：Implemented

沿用既有行业成员、共享协议和企业专用实现的装配边界。荣耀、联想、传音、影石、石头科技分别使用公司编号 801 至 805，物理来源编号按公司编号乘十后分配独立后缀。每个可执行入口核对官网授权域、请求分区、分页终止证据和稳定职位标识。企业特殊规则留在企业模块，目录不加载执行逻辑。

## 官网分区

| 企业 | 官网入口 | 同步范围与依据 |
| --- | --- | --- |
| 荣耀 | [官方招聘导航](https://www.honor.com/cn/career/) | 大易实习、应届生、博士生、社招四个独立套件。应届生和博士生同属校招。按 `postTypeCode` 查询职类。 |
| 联想 | [校园门户](https://talent.lenovo.com.cn/position)、[全球招聘](https://jobs.lenovo.com/zh_CN/careers/) | 校园站按 `projectType` 区分实习 2、应届生 1、人才项目 3，空列表核对项目状态。全球站保留中国和社会招聘筛选，核对页面回显、翻页位置和详情编号。 |
| 传音 | [实习](https://transsion.zhiye.com/intern/jobs)、[校招](https://transsion.zhiye.com/campus/jobs)、[社招](https://transsion.zhiye.com/social/jobs) | 北森校招同时查询普通、AI 专项、海东青和校园大使，详情按 2、4、5、6 分区还原。职类使用 `ClassificationOne`。 |
| 影石 | [校园招聘](https://arashivision.jobs.feishu.cn/campus/position/list)、[社会招聘](https://arashivision.jobs.feishu.cn/social/position/list) | 两个门户都发布实习。按 `recruit_type` 分流，沿用各自的职位详情地址。职位列表缺少稳定的职能编号，保留本地分类。 |
| 石头科技 | [实习](https://roborock.zhiye.com/intern/jobs)、[校招](https://roborock.zhiye.com/campus/jobs)、[社招](https://roborock.zhiye.com/social/jobs) | 北森按招聘类别 3、2、1 分开同步，职类查询使用 `ClassificationOne` 字典。 |

同一渠道的分区保留不同来源编号，验收时按官网职位编号检查交集。官网参考总数不决定覆盖状态。未取得可信的岗位方向映射时不在请求中限制职类。联想社招的英文工作领域只在本地辅助分类，优先采用明确的职位名称。

## 岗位方向和展示

按官网标题与职责核实二级方向。互联网/科技区分影像硬件、影像效果开发、影像测试和驱动开发。智能制造增加热设计，将结构工程师归入机械设计，将机器人运动规划与控制归入机器人控制。仅匹配明确的专业职责，避免用“影像”“驱动”“结构”等单词覆盖产品、算法、采购和工艺岗位。

公司图标通过行业媒体目录提供，页面不访问外部图片服务。荣耀、联想和影石使用 [Simple Icons](https://simpleicons.org/) 图标，传音和石头科技分别使用[传音官网](https://www.transsion.com/zh-CN)和[石头科技官网](https://us.roborock.com/)的标识。

## 验收

针对官网真实字段编写脱敏离线样本，覆盖渠道间分流、正文缺失及协议异常。使用正式验收命令执行两个完整轮次，保留原有速率和本地准入，不改动个人库。未通过的来源不能默认调度。使用旧目录创建临时库，再由同版本的完整目录启动，检查行业开关、招聘类型和手动停用的旧渠道。
