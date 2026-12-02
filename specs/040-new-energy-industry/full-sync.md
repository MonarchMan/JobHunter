# 新能源行业真实同步验收

验收日期为 2026-12-02。[接入清单](research.md)中的 41 家企业共 87 个物理来源，均已完成两轮 Worker 全量同步。

## HTTP 来源追加验收

| 来源 | 首轮入库 | 次轮未变 | 首末职位编号 |
| --- | ---: | ---: | --- |
| 雄韬校招 | 11 | 11 | 67772 / 47608 |
| 格力钛社招 | 6 | 6 | 2201206ZABC54S5P / 220119B1X97C8H94 |
| 格力钛校招 | 13 | 13 | 2510157G0NFY17XP / 230831BB6WBFYTMW |
| 格力钛普工 | 0 | 0 | 官网返回有效空列表 |

四个来源共执行八次任务，覆盖均完整，第二轮新增、修订、隔离均为零。

## 首批 83 个来源的入库与去重

首轮发现 **14,383** 条，第二轮发现 **14,382** 条，各个来源的验收库合计 **13,081** 条职位记录。第二轮新增 0 条，修订 2 条，未变 13,078 条。两轮均无职位的官方来源共 9 个。

每个来源使用独立 SQLite，同一来源分两次入队。两轮均成功并确认列表完整，隔离记录和重复职位主键均为零。用每次扫描对应的职位观察记录核对入库数，再按来源及官方职位 ID 检查数据库唯一性。按企业比较不同来源的入库 ID 集合，也未发现同一官网 ID 重复入库。对公开详情可复用的来源，保留有效的官网详情缓存，每轮仍重新翻完列表。

验收放开岗位族筛选，沿用现行地域规则。首轮过滤列依次为境外、地点未知、岗位族、官网缺正文。来源之间独立计数。各项均为验收库结果，用户日常运行库与个人资料未参与本次写入。

宁德时代社招有 27 条职位，已逐条核对列表展开区与同 ID 的独立详情，均无实质正文、图片或附件。详情原文分别为 「暂无」23 条、「待定」1 条、「待完善」1 条、「--」1 条、「空白」1 条。这些职位计入发现和官网缺正文，不新建职位。例如[第 49 页的电力一次设计岗位](https://talent.catl.com/social-recruitment/catlhr/98098#/job/8a714507-d111-4062-b980-0c624fef8914)。

| 企业 | 来源 | 两轮发现 | 首轮新增 | 首轮过滤 | 第二轮新增 / 修订 / 未变 | 库中职位 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 宁德时代 | `catl.campus` | 572 / 572 | 566 | 1 / 5 / 0 / 0 | 0 / 0 / 566 | 566 |
| 宁德时代 | `catl.social` | 4136 / 4135 | 3750 | 140 / 219 / 0 / 27 | 0 / 2 / 3747 | 3750 |
| 宁德新能源 | `atl.intern` | 4 / 4 | 3 | 0 / 1 / 0 / 0 | 0 / 0 / 3 | 3 |
| 宁德新能源 | `atl.campus` | 57 / 57 | 57 | 0 / 0 / 0 / 0 | 0 / 0 / 57 | 57 |
| 宁德新能源 | `atl.social` | 155 / 155 | 149 | 0 / 6 / 0 / 0 | 0 / 0 / 149 | 149 |
| 新能安 | `ampace.intern` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 新能安 | `ampace.campus` | 45 / 45 | 45 | 0 / 0 / 0 / 0 | 0 / 0 / 45 | 45 |
| 新能安 | `ampace.social` | 401 / 401 | 386 | 4 / 11 / 0 / 0 | 0 / 0 / 386 | 386 |
| 欣旺达 | `sunwoda.intern` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 欣旺达 | `sunwoda.campus` | 1199 / 1199 | 1190 | 0 / 9 / 0 / 0 | 0 / 0 / 1190 | 1190 |
| 欣旺达 | `sunwoda.social` | 121 / 121 | 119 | 0 / 2 / 0 / 0 | 0 / 0 / 119 | 119 |
| 珠海冠宇 | `cosmx.campus` | 110 / 110 | 109 | 0 / 1 / 0 / 0 | 0 / 0 / 109 | 109 |
| 珠海冠宇 | `cosmx.social` | 120 / 120 | 115 | 0 / 5 / 0 / 0 | 0 / 0 / 115 | 115 |
| 亿纬锂能 | `eve.campus` | 110 / 110 | 108 | 0 / 2 / 0 / 0 | 0 / 0 / 108 | 108 |
| 亿纬锂能 | `eve.social` | 1189 / 1189 | 1151 | 0 / 38 / 0 / 0 | 0 / 0 / 1151 | 1151 |
| 亿纬锂能 | `eve.staff` | 53 / 53 | 53 | 0 / 0 / 0 / 0 | 0 / 0 / 53 | 53 |
| 国轩高科 | `gotion.intern` | 4 / 4 | 4 | 0 / 0 / 0 / 0 | 0 / 0 / 4 | 4 |
| 国轩高科 | `gotion.campus` | 602 / 602 | 555 | 11 / 36 / 0 / 0 | 0 / 0 / 555 | 555 |
| 国轩高科 | `gotion.social` | 334 / 334 | 331 | 0 / 3 / 0 / 0 | 0 / 0 / 331 | 331 |
| 远景能源 | `envision-energy.intern` | 4 / 4 | 4 | 0 / 0 / 0 / 0 | 0 / 0 / 4 | 4 |
| 远景能源 | `envision-energy.campus` | 173 / 173 | 161 | 4 / 8 / 0 / 0 | 0 / 0 / 161 | 161 |
| 远景能源 | `envision-energy.social` | 5 / 5 | 0 | 5 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 海辰储能 | `hithium.campus` | 277 / 277 | 268 | 2 / 7 / 0 / 0 | 0 / 0 / 268 | 268 |
| 海辰储能 | `hithium.social` | 500 / 500 | 468 | 0 / 32 / 0 / 0 | 0 / 0 / 468 | 468 |
| 锂威 | `liwinon.intern` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 锂威 | `liwinon.campus` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 锂威 | `liwinon.social` | 2 / 2 | 2 | 0 / 0 / 0 / 0 | 0 / 0 / 2 | 2 |
| 中创新航 | `calb.intern` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 中创新航 | `calb.campus` | 71 / 71 | 71 | 0 / 0 / 0 / 0 | 0 / 0 / 71 | 71 |
| 中创新航 | `calb.social` | 173 / 173 | 173 | 0 / 0 / 0 / 0 | 0 / 0 / 173 | 173 |
| 蜂巢能源 | `svolt.campus` | 205 / 205 | 205 | 0 / 0 / 0 / 0 | 0 / 0 / 205 | 205 |
| 蜂巢能源 | `svolt.social` | 80 / 80 | 80 | 0 / 0 / 0 / 0 | 0 / 0 / 80 | 80 |
| 孚能科技 | `farasis.intern` | 1 / 1 | 1 | 0 / 0 / 0 / 0 | 0 / 0 / 1 | 1 |
| 孚能科技 | `farasis.campus` | 26 / 26 | 26 | 0 / 0 / 0 / 0 | 0 / 0 / 26 | 26 |
| 孚能科技 | `farasis.social` | 46 / 46 | 46 | 0 / 0 / 0 / 0 | 0 / 0 / 46 | 46 |
| 力神 | `lishen.campus` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 力神 | `lishen.social` | 3 / 3 | 3 | 0 / 0 / 0 / 0 | 0 / 0 / 3 | 3 |
| 长虹能源 | `changhong-energy.campus` | 23 / 23 | 14 | 9 / 0 / 0 / 0 | 0 / 0 / 14 | 14 |
| 长虹能源 | `changhong-energy.social` | 5 / 5 | 5 | 0 / 0 / 0 / 0 | 0 / 0 / 5 | 5 |
| 远东控股 | `fegroup.intern` | 14 / 14 | 13 | 0 / 1 / 0 / 0 | 0 / 0 / 13 | 13 |
| 远东控股 | `fegroup.campus` | 56 / 56 | 54 | 1 / 1 / 0 / 0 | 0 / 0 / 54 | 54 |
| 远东控股 | `fegroup.social` | 232 / 232 | 221 | 0 / 11 / 0 / 0 | 0 / 0 / 221 | 221 |
| 卫蓝 | `welion.social` | 9 / 9 | 9 | 0 / 0 / 0 / 0 | 0 / 0 / 9 | 9 |
| 星恒电源 | `xingheng.intern` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 星恒电源 | `xingheng.campus` | 43 / 43 | 43 | 0 / 0 / 0 / 0 | 0 / 0 / 43 | 43 |
| 星恒电源 | `xingheng.social` | 26 / 26 | 26 | 0 / 0 / 0 / 0 | 0 / 0 / 26 | 26 |
| 超威 | `chilwee.campus` | 2 / 2 | 2 | 0 / 0 / 0 / 0 | 0 / 0 / 2 | 2 |
| 超威 | `chilwee.social` | 5 / 5 | 4 | 1 / 0 / 0 / 0 | 0 / 0 / 4 | 4 |
| 旭派电池 | `xupai.social` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 万向 | `wanxiang.campus` | 5 / 5 | 3 | 0 / 2 / 0 / 0 | 0 / 0 / 3 | 3 |
| 万向 | `wanxiang.social` | 25 / 25 | 0 | 0 / 25 / 0 / 0 | 0 / 0 / 0 | 0 |
| 万向 | `wanxiang.social.project` | 242 / 242 | 242 | 0 / 0 / 0 / 0 | 0 / 0 / 242 | 242 |
| 豪鹏 | `highpowertech.campus` | 22 / 22 | 22 | 0 / 0 / 0 / 0 | 0 / 0 / 22 | 22 |
| 清陶 | `qingtao.campus` | 8 / 8 | 8 | 0 / 0 / 0 / 0 | 0 / 0 / 8 | 8 |
| 双登 | `shoto.social` | 1 / 1 | 0 | 1 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 海四达 | `highstar.campus` | 29 / 29 | 29 | 0 / 0 / 0 / 0 | 0 / 0 / 29 | 29 |
| 海四达 | `highstar.social` | 54 / 54 | 53 | 0 / 1 / 0 / 0 | 0 / 0 / 53 | 53 |
| 阳光电源 | `sungrow.campus` | 183 / 183 | 178 | 0 / 5 / 0 / 0 | 0 / 0 / 178 | 178 |
| 阳光电源 | `sungrow.social` | 427 / 427 | 160 | 0 / 267 / 0 / 0 | 0 / 0 / 160 | 160 |
| 海博思创 | `hyperstrong.campus` | 33 / 33 | 33 | 0 / 0 / 0 / 0 | 0 / 0 / 33 | 33 |
| 海博思创 | `hyperstrong.social` | 51 / 51 | 36 | 4 / 11 / 0 / 0 | 0 / 0 / 36 | 36 |
| 正泰新能源 | `chint-energy.campus` | 11 / 11 | 11 | 0 / 0 / 0 / 0 | 0 / 0 / 11 | 11 |
| 正泰新能源 | `chint-energy.social` | 8 / 8 | 0 | 0 / 8 / 0 / 0 | 0 / 0 / 0 | 0 |
| 固德威 | `goodwe.campus` | 40 / 40 | 40 | 0 / 0 / 0 / 0 | 0 / 0 / 40 | 40 |
| 固德威 | `goodwe.social` | 308 / 308 | 288 | 0 / 20 / 0 / 0 | 0 / 0 / 288 | 288 |
| 古瑞瓦特 | `growatt.social` | 10 / 10 | 10 | 0 / 0 / 0 / 0 | 0 / 0 / 10 | 10 |
| 正浩创新 | `ecoflow.campus` | 68 / 68 | 66 | 0 / 2 / 0 / 0 | 0 / 0 / 66 | 66 |
| 正浩创新 | `ecoflow.social` | 129 / 129 | 128 | 0 / 1 / 0 / 0 | 0 / 0 / 128 | 128 |
| 中天科技 | `ztt.campus` | 8 / 8 | 8 | 0 / 0 / 0 / 0 | 0 / 0 / 8 | 8 |
| 中天科技 | `ztt.social` | 2 / 2 | 1 | 0 / 1 / 0 / 0 | 0 / 0 / 1 | 1 |
| 华友钴业 | `huayou.campus` | 189 / 189 | 102 | 0 / 87 / 0 / 0 | 0 / 0 / 102 | 102 |
| 华友钴业 | `huayou.social` | 159 / 159 | 97 | 0 / 62 / 0 / 0 | 0 / 0 / 97 | 97 |
| 华友钴业 | `huayou.blue-collar` | 16 / 16 | 15 | 0 / 1 / 0 / 0 | 0 / 0 / 15 | 15 |
| 容百 | `ronbay.campus` | 292 / 292 | 273 | 14 / 5 / 0 / 0 | 0 / 0 / 273 | 273 |
| 容百 | `ronbay.social` | 67 / 67 | 66 | 0 / 1 / 0 / 0 | 0 / 0 / 66 | 66 |
| 当升科技 | `easpring.campus` | 63 / 63 | 52 | 0 / 11 / 0 / 0 | 0 / 0 / 52 | 52 |
| 厦钨 | `cxtc.social` | 4 / 4 | 4 | 0 / 0 / 0 / 0 | 0 / 0 / 4 | 4 |
| 厦钨 | `cxtc.campus` | 13 / 13 | 13 | 0 / 0 / 0 / 0 | 0 / 0 / 13 | 13 |
| 中伟新材料 | `cngr.campus` | 22 / 22 | 11 | 10 / 1 / 0 / 0 | 0 / 0 / 11 | 11 |
| 中伟新材料 | `cngr.social` | 661 / 661 | 504 | 1 / 156 / 0 / 0 | 0 / 0 / 504 | 504 |
| 湖南德赛 | `desay-hunan.campus` | 0 / 0 | 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| 贝特瑞 | `btrchina.campus` | 12 / 12 | 12 | 0 / 0 / 0 / 0 | 0 / 0 / 12 | 12 |
| 贝特瑞 | `btrchina.social` | 28 / 28 | 26 | 0 / 2 / 0 / 0 | 0 / 0 / 26 | 26 |

宁德时代社招第二轮翻页期间官网总数发生变化。两个财经数智化产品工程师职位（[资金方向](https://talent.catl.com/social-recruitment/catlhr/98098#/job/4a4b9c70-6ec1-478c-ada5-991d91cf9373)、[财务共享方向](https://talent.catl.com/social-recruitment/catlhr/98098#/job/d99c0d60-d42a-414c-8226-6e8a09a2c1a7)）的工作地点由宁德变为宁德、厦门，原记录各产生一次修订。首轮的[运营管理工程师（呼叫中心主管）](https://talent.catl.com/social-recruitment/catlhr/98098#/job/f2df39e0-584c-4cb8-91d6-910d2b3d5ae0)在次轮没有再次出现。末页已确认，覆盖完整；由于官网总数在扫描期间变化，本轮保留该职位的原状态。

宁德时代全球校招、博士、CTP、专业技术四个专题分别发现 357、102、26、133 个职位。按租户 UUID 合并 46 条重复投放，得到 572 个独立职位。同期对照两两交集，全球与博士重叠 34 个，博士与 CTP 重叠 12 个。

## 已验收来源的正文复核

保留早先通过验收的原任务和数据库。对 Moka、北森和大易保存的真实记录离线应用新版适配器，原入库中有 **71** 条只有占位文字或空编号。按相同职位集合和地域规则，新库将保留 **13,010** 条。上方表格列的是原任务实际写入数。

| 来源 | 协议 | 原入库 | 新版从原入库跳过 | 原已被地域过滤的占位 | 新版保留 |
| --- | --- | ---: | ---: | ---: | ---: |
| `cngr.social` | 大易 | 504 | 1 | 0 | 503 |
| `easpring.campus` | Moka | 52 | 25 | 0 | 27 |
| `envision-energy.campus` | Moka | 161 | 4 | 0 | 157 |
| `eve.social` | 大易 | 1151 | 9 | 0 | 1142 |
| `farasis.social` | 北森 | 46 | 2 | 0 | 44 |
| `fegroup.social` | 大易 | 221 | 1 | 0 | 220 |
| `highstar.campus` | 北森 | 29 | 1 | 0 | 28 |
| `hithium.social` | Moka | 468 | 19 | 10 | 449 |
| `huayou.blue-collar` | 大易 | 15 | 1 | 0 | 14 |
| `huayou.social` | 大易 | 97 | 1 | 0 | 96 |
| `hyperstrong.social` | Moka | 36 | 2 | 0 | 34 |
| `sungrow.social` | Moka | 160 | 1 | 7 | 159 |
| `svolt.social` | 北森 | 80 | 4 | 0 | 76 |

Moka 五个来源保存了 1,214 份详情，68 份正文整段为“暂无”，其中 17 份原已按地域过滤。每家公司抽查一条独立官网详情，均无其他正文或附件。旧缓存只有文字，不能逐条还原当时的媒体状态。北森和大易 53 个来源共回放 7,323 条可读取正文，发现 20 条原入库记录只有斜杠、“无”、数字或空编号。北森另外 90 条原已按地域过滤，验收库没有保存其行内正文，原入库数不受影响。

离线复核不会改写历史职位或任务。后续同步对已有职位只记本轮观察，保留此前有效的正文；对没有实质正文的新职位跳过写入。

## 官网职位抽样

按官网列表顺序核对首末页样本，部分来源取该页实际入库的职位。页内展开的职位链接指向展示正文的列表页，旁列独立编号或稳定指纹。集团目录同时保留企业和职位的发布单位。可在本地 `var/research/new-energy/runs/` 的对应验收库查询父任务、扫描明细、正文与观察记录。

| 来源 | 首页样本 | 末页样本 |
| --- | --- | --- |
| `catl.campus` | [碳材料研发工程师](https://app.mokahr.com/campus-recruitment/catlhr/148948#/job/3b8579dc-e77e-42f0-84f3-52e224c3d32f) · `3b8579dc-e77e-42f0-84f3-52e224c3d32f` | [供应链质量管理技术员](https://app.mokahr.com/campus-recruitment/catlhr/149434#/job/14dce31c-14d8-47a9-803e-58d5eb1c50bb) · `14dce31c-14d8-47a9-803e-58d5eb1c50bb` |
| `catl.social` | [集成方案工程师](https://talent.catl.com/social-recruitment/catlhr/98098#/job/a09bcc1e-a0dc-4493-9e2b-06ee6fc3db3c) · `a09bcc1e-a0dc-4493-9e2b-06ee6fc3db3c` | [项目管理工程师（PMO）](https://talent.catl.com/social-recruitment/catlhr/98098#/job/16fef911-2838-45e5-aa2b-df462176606b) · `16fef911-2838-45e5-aa2b-df462176606b`（已过滤） |
| `atl.intern` | [2027届 秋招校园大使](https://zhaopin.atlbattery.com/SU5ff30f5b9b0d78e6f4283a0b/pb/posDetail.html?postId=6a5b17aee05c792b8eac310a&postType=intern) · `6a5b17aee05c792b8eac310a`（已过滤） | [A Top人才专项](https://zhaopin.atlbattery.com/SU5ff30f5b9b0d78e6f4283a0b/pb/posDetail.html?postId=6a8916de4315481304cc3777&postType=intern) · `6a8916de4315481304cc3777` |
| `atl.campus` | [2027届秋招 安全技术研发工程师](https://zhaopin.atlbattery.com/SU5ff30f5b9b0d78e6f4283a0b/pb/posDetail.html?postId=6b04f69580d178ea73b3c024&postType=campus) · `6b04f69580d178ea73b3c024` | [2027届秋招 电芯产品开发工程师-日语](https://zhaopin.atlbattery.com/SU5ff30f5b9b0d78e6f4283a0b/pb/posDetail.html?postId=6a7d71431ad6db7cf800b1e8&postType=campus) · `6a7d71431ad6db7cf800b1e8` |
| `atl.social` | [电气设计资深工程师](https://wecruit.hotjob.cn/SU626b761ebef57c796a85418f/pb/posDetail.html?postId=6a423c7d87f0b47896f4da14&postType=society) · `6a423c7d87f0b47896f4da14` | [视觉工程师](https://wecruit.hotjob.cn/SU626b761ebef57c796a85418f/pb/posDetail.html?postId=698ca4258e515379dcef993a&postType=society) · `698ca4258e515379dcef993a` |
| `ampace.intern` | 官网无职位 | 官网无职位 |
| `ampace.campus` | [27届秋招 工艺开发工程师](https://ampace.hotjob.cn/SU6619d98e1eb8053acd618afb/pb/posDetail.html?postId=6b07feb1e71196a618f7433b&postType=campus) · `6b07feb1e71196a618f7433b` | [27届秋招 AIDC解决方案售前技术工程师](https://ampace.hotjob.cn/SU6619d98e1eb8053acd618afb/pb/posDetail.html?postId=6a7d8ff943154813049a6d28&postType=campus) · `6a7d8ff943154813049a6d28` |
| `ampace.social` | [传播实习生](https://ampace.hotjob.cn/SU6619d98e1eb8053acd618afb/pb/posDetail.html?postId=6b0e16cf61ebd57a0a6ba265&postType=society) · `6b0e16cf61ebd57a0a6ba265` | [材料测试工程师](https://ampace.hotjob.cn/SU6619d98e1eb8053acd618afb/pb/posDetail.html?postId=6618f9bb1eb8053acd5fbbbc&postType=society) · `6618f9bb1eb8053acd5fbbbc` |
| `sunwoda.intern` | 官网无职位 | 官网无职位 |
| `sunwoda.campus` | [质量工程师-动力-宜昌](https://sunwodacampus.zhiye.com/campus/detail?jobAdId=708296ba-8803-40f3-b0eb-374551a96f16) · `708296ba-8803-40f3-b0eb-374551a96f16` | [2027届校园大使](https://sunwodacampus.zhiye.com/1547436686/detail?jobAdId=4bcad905-38ee-42cc-ba45-d1157cfac103) · `4bcad905-38ee-42cc-ba45-d1157cfac103` |
| `sunwoda.social` | [EHS数字化高级工程师-集团总部](https://sunwoda.zhiye.com/social/detail?jobAdId=8eb797f2-b3d9-4b18-bdee-453951e4c67e) · `8eb797f2-b3d9-4b18-bdee-453951e4c67e` | [销售文员-普瑞赛思](https://sunwoda.zhiye.com/social/detail?jobAdId=fecc6c25-757a-4465-ad92-dbfe732ab7df) · `fecc6c25-757a-4465-ad92-dbfe732ab7df` |
| `cosmx.campus` | [技术支持工程师(J12755)](https://cosmx.zhiye.com/campus/detail?jobAdId=674fa5c1-1232-4176-8d57-b80849f12aaa) · `674fa5c1-1232-4176-8d57-b80849f12aaa` | [电芯产品开发工程师（珠海）(J12631)](https://cosmx.zhiye.com/campus/detail?jobAdId=f56a499f-42bc-454d-8c33-1ced66dba586) · `f56a499f-42bc-454d-8c33-1ced66dba586` |
| `cosmx.social` | [设备工程师/主任工程师(J11343)](https://cosmx.zhiye.com/social/detail?jobAdId=89c515e9-406f-4be1-953c-2bb367eda43d) · `89c515e9-406f-4be1-953c-2bb367eda43d` | [项目工程师-Technical Project Management（J11147）](https://cosmx.zhiye.com/social/detail?jobAdId=2eed86c4-5bfe-4d7d-9678-30153690293d) · `2eed86c4-5bfe-4d7d-9678-30153690293d` |
| `eve.campus` | [2027-博士人才专项](https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/posDetail.html?postId=6b0d313561ebd57a0a6b388f&postType=campus) · `6b0d313561ebd57a0a6b388f`（已过滤） | [2027-项目管理工程师（武汉）](https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/posDetail.html?postId=6a96d8b5829af219b7d747fd&postType=campus) · `6a96d8b5829af219b7d747fd` |
| `eve.social` | [生产主管/经理](https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/posDetail.html?postId=6b0e7651ea72024adbc94f4d&postType=society) · `6b0e7651ea72024adbc94f4d` | [数字化高级工程师](https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/posDetail.html?postId=670910b21c240e54e1e5e446&postType=society) · `670910b21c240e54e1e5e446` |
| `eve.staff` | [技师（合肥基地）](https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/posDetail.html?postId=6af6bd61e71196a618eb5d81&postType=overseas) · `6af6bd61e71196a618eb5d81` | [高低压电工](https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/posDetail.html?postId=67bc48bc6202cc7916c17974&postType=overseas) · `67bc48bc6202cc7916c17974` |
| `gotion.intern` | [政务事务实习生(J15827)](https://gotion.zhiye.com/intern/detail?jobAdId=4456147a-d59e-42bb-9717-df179360a259) · `4456147a-d59e-42bb-9717-df179360a259` | [培训实习生(J12870)](https://gotion.zhiye.com/intern/detail?jobAdId=2cabbeed-a069-465a-a01f-13d75f10f673) · `2cabbeed-a069-465a-a01f-13d75f10f673` |
| `gotion.campus` | [热管理工程师（27届博士 工研总院）(J16336)](https://gotion.zhiye.com/campus/detail?jobAdId=8ab952ff-dd7b-421a-a03e-3c1c29e4cd1c) · `8ab952ff-dd7b-421a-a03e-3c1c29e4cd1c` | [结构工程师-亚太业务板块(J15899)](https://gotion.zhiye.com/campus/detail?jobAdId=0bf66ca1-1ac7-4459-8ce7-f8555a64491e) · `0bf66ca1-1ac7-4459-8ce7-f8555a64491e` |
| `gotion.social` | [制程品质工程师(J15565)](https://gotion.zhiye.com/social/detail?jobAdId=24aecc70-7ff3-4e94-ac7f-c89955fcd9be) · `24aecc70-7ff3-4e94-ac7f-c89955fcd9be` | [资深研发工程师（工艺）](https://gotion.zhiye.com/social/detail?jobAdId=bc25a272-b914-4d9e-ae14-fadefb1498ec) · `bc25a272-b914-4d9e-ae14-fadefb1498ec` |
| `envision-energy.intern` | [AI算法工程师（实习）](https://envision-career.com/campus-recruitment/envisiongroup/43123/#/job/abf5df2b-c4d2-4183-9cb3-aafb1e1b268f) · `abf5df2b-c4d2-4183-9cb3-aafb1e1b268f` | [大模型后端开发实习生（实习）](https://envision-career.com/campus-recruitment/envisiongroup/43123/#/job/36a6a5b1-c18f-4c9f-90dd-7e65168dbbd2) · `36a6a5b1-c18f-4c9f-90dd-7e65168dbbd2` |
| `envision-energy.campus` | [人力资源](https://envision-career.com/campus-recruitment/envisiongroup/43123/#/job/5b174a4c-2289-4725-a28a-c77a9fe95f87) · `5b174a4c-2289-4725-a28a-c77a9fe95f87`（已过滤） | [Field Process Engineer（LATAM）](https://envision-career.com/campus-recruitment/envisiongroup/43123/#/job/4137058c-e39f-475f-b88f-f6e7c210eb15) · `4137058c-e39f-475f-b88f-f6e7c210eb15`（已过滤） |
| `envision-energy.social` | [Sr Manager EHS](https://careers.envision-energy.com/en_US/careersmarketplace/JobDetail/Pune-Maharashtra-India-Sr-Manager-EHS/619) · `619`（已过滤） | [Business Director-Green Hydrogen Trading](https://careers.envision-energy.com/en_US/careersmarketplace/JobDetail/Seoul-Seoul-teukbyeolsi-Seoul-Korea-Republic-of-Business-Director-Green-Hydrogen-Trading/206) · `206`（已过滤） |
| `hithium.campus` | [弱电智能化工程师-海外](https://app.mokahr.com/campus-recruitment/hithium/70080/#/job/0a51f1b7-670c-4b72-a9bd-f0a845c4d2a4) · `0a51f1b7-670c-4b72-a9bd-f0a845c4d2a4` | [商标助理工程师](https://app.mokahr.com/campus-recruitment/hithium/70080/#/job/608927c6-e86b-436f-a4d1-091cb3fc8c5f) · `608927c6-e86b-436f-a4d1-091cb3fc8c5f` |
| `hithium.social` | [系统资深/高级工程师-家储](https://app.mokahr.com/social-recruitment/hithium/142605/#/job/aa7479b2-85fc-4ffe-a9d8-01290c6f957c) · `aa7479b2-85fc-4ffe-a9d8-01290c6f957c` | [同行业--生产技术员](https://app.mokahr.com/social-recruitment/hithium/142605/#/job/ea25eab0-aa2a-4aaf-b19a-b456e2d4bfcf) · `ea25eab0-aa2a-4aaf-b19a-b456e2d4bfcf` |
| `liwinon.intern` | 官网无职位 | 官网无职位 |
| `liwinon.campus` | 官网无职位 | 官网无职位 |
| `liwinon.social` | [MQE工程师（浙江）](https://liwinon.zhiye.com/social/detail?jobAdId=cff6aed0-3c8f-4264-ba96-a2d2711a0fa8) · `cff6aed0-3c8f-4264-ba96-a2d2711a0fa8` | [测试设备工程师（浙江）](https://liwinon.zhiye.com/social/detail?jobAdId=c72184fc-3488-4b75-9154-233ccc339000) · `c72184fc-3488-4b75-9154-233ccc339000` |
| `calb.intern` | 官网无职位 | 官网无职位 |
| `calb.campus` | [安全工程师（江门2027届）(J14783)](https://calbjs.zhiye.com/campus/detail?jobAdId=a47b5e6e-62b4-4c52-9c5d-6b3d8f8111a3) · `a47b5e6e-62b4-4c52-9c5d-6b3d8f8111a3` | [质量工程师（武汉基地2027届）(J14690)](https://calbjs.zhiye.com/campus/detail?jobAdId=8fa49987-db20-42c1-ae11-20a394b99b5c) · `8fa49987-db20-42c1-ae11-20a394b99b5c` |
| `calb.social` | [电极工艺资深工程师（信阳）(J14381)](https://calbjs.zhiye.com/social/detail?jobAdId=952f7b02-6dcf-43ee-af1e-b7d7bd68fd0e) · `952f7b02-6dcf-43ee-af1e-b7d7bd68fd0e` | [国际营销工程师](https://calbjs.zhiye.com/social/detail?jobAdId=50e67819-b182-416e-8e94-5367367d943e) · `50e67819-b182-416e-8e94-5367367d943e` |
| `svolt.campus` | [校招-HRBP](https://svolt.zhiye.com/campus/detail?jobAdId=6fc62556-c0eb-4f60-a76f-9a2a5ff962db) · `6fc62556-c0eb-4f60-a76f-9a2a5ff962db` | [设备工程岗（生产）](https://svolt.zhiye.com/campus/detail?jobAdId=eace4ce6-876d-41a7-9275-cc22d4609358) · `eace4ce6-876d-41a7-9275-cc22d4609358` |
| `svolt.social` | [质量经理-上饶基地](https://svolt.zhiye.com/social/detail?jobAdId=5664832c-e1b2-4c12-b31b-f91364b5dc2f) · `5664832c-e1b2-4c12-b31b-f91364b5dc2f` | [工艺开发岗专家](https://svolt.zhiye.com/social/detail?jobAdId=85f6a720-2dc1-48c0-9ac0-c0ef5ca425b0) · `85f6a720-2dc1-48c0-9ac0-c0ef5ca425b0` |
| `farasis.intern` | [实习生](https://farasisenergy.zhiye.com/intern/detail?jobAdId=790e7d59-3abe-4943-a809-abcbc82e5dec) · `790e7d59-3abe-4943-a809-abcbc82e5dec` | [实习生](https://farasisenergy.zhiye.com/intern/detail?jobAdId=790e7d59-3abe-4943-a809-abcbc82e5dec) · `790e7d59-3abe-4943-a809-abcbc82e5dec` |
| `farasis.campus` | [电芯材料研发资深工程师](https://farasisenergy.zhiye.com/campus/detail?jobAdId=1d6427f8-860a-4f78-ae77-9512be4a9698) · `1d6427f8-860a-4f78-ae77-9512be4a9698` | [工艺工程师](https://farasisenergy.zhiye.com/campus/detail?jobAdId=4a1b956e-9447-4f0d-a7b7-07db0c11f87d) · `4a1b956e-9447-4f0d-a7b7-07db0c11f87d` |
| `farasis.social` | [普工](https://farasisenergy.zhiye.com/social/detail?jobAdId=2dfe801c-ba90-43a9-932b-0be48ee40343) · `2dfe801c-ba90-43a9-932b-0be48ee40343` | [体系专员](https://farasisenergy.zhiye.com/social/detail?jobAdId=fd0a5322-96a8-4824-8bbd-c27352a177c0) · `fd0a5322-96a8-4824-8bbd-c27352a177c0` |
| `lishen.campus` | 官网无职位 | 官网无职位 |
| `lishen.social` | [先进电池技术开发](https://wecruit.hotjob.cn/SU69a4f2ba8e515379dc0034e8/pb/posDetail.html?postId=6a4378c195ac2666e9471d22&postType=society) · `6a4378c195ac2666e9471d22` | [干部管理](https://wecruit.hotjob.cn/SU69a4f2ba8e515379dc0034e8/pb/posDetail.html?postId=69b10c1fbe908548be34fd32&postType=society) · `69b10c1fbe908548be34fd32` |
| `changhong-energy.campus` | [会计](https://zhaopin.changhong.com/SU6886eae30287e94ac767de53/pb/posDetail.html?postId=6a9e292c8848e65b526be709&postType=campus) · `6a9e292c8848e65b526be709` | [研发工程师](https://zhaopin.changhong.com/SU6886eae30287e94ac767de53/pb/posDetail.html?postId=6a9e29705ef5952c2eabcf9f&postType=campus) · `6a9e29705ef5952c2eabcf9f` |
| `changhong-energy.social` | [电商项目经理](https://zhaopin.changhong.com/SU6886eae30287e94ac767de53/pb/posDetail.html?postId=6af3ce858848e65b5270ddd2&postType=society) · `6af3ce858848e65b5270ddd2` | [研发工程师](https://zhaopin.changhong.com/SU6886eae30287e94ac767de53/pb/posDetail.html?postId=68c118550287e94ac76873a4&postType=society) · `68c118550287e94ac76873a4` |
| `fegroup.intern` | [行政人力实习生](https://wecruit.hotjob.cn/SU641d034b2f9d246c37bb1704/pb/posDetail.html?postId=6ab0e047fea5e04bda740494&postType=intern) · `6ab0e047fea5e04bda740494` | [行政实习生](https://wecruit.hotjob.cn/SU641d034b2f9d246c37bb1704/pb/posDetail.html?postId=64febdf18ac1ca625b4bbaad&postType=intern) · `64febdf18ac1ca625b4bbaad` |
| `fegroup.campus` | [智能化工程师（远东股份-2027校招）](https://wecruit.hotjob.cn/SU641d034b2f9d246c37bb1704/pb/posDetail.html?postId=6af5617580d178ea73a9a9f9&postType=campus) · `6af5617580d178ea73a9a9f9` | [电力线缆研发工程师（2027校招）](https://wecruit.hotjob.cn/SU641d034b2f9d246c37bb1704/pb/posDetail.html?postId=6a87eb341ad6db7cf81f76bd&postType=campus) · `6a87eb341ad6db7cf81f76bd` |
| `fegroup.social` | [海外战略人才寻猎专家](https://wecruit.hotjob.cn/SU641d034b2f9d246c37bb1704/pb/posDetail.html?postId=6adad900f0cfabf2b40269ab&postType=society) · `6adad900f0cfabf2b40269ab` | [战略经营经理](https://wecruit.hotjob.cn/SU641d034b2f9d246c37bb1704/pb/posDetail.html?postId=63178f1b2f9d2407a8bd1a87&postType=society) · `63178f1b2f9d2407a8bd1a87` |
| `welion.social` | [固态电芯材料研发高级工程师](https://www.welion.tech/zh/jobs/) · `11` | [储能销售](https://www.welion.tech/zh/jobs/) · `1` |
| `xingheng.intern` | 官网无职位 | 官网无职位 |
| `xingheng.campus` | [2027应届生-海外销售工程师 （西班牙/俄语方向）(J10978)](https://xingheng.zhiye.com/campus/detail?jobAdId=e2997d78-1d25-4870-86fc-77e2a3e22e5c) · `e2997d78-1d25-4870-86fc-77e2a3e22e5c` | [2027应届生-IE工程师(J10939)](https://xingheng.zhiye.com/campus/detail?jobAdId=8ceba2ce-6f96-407e-8771-c885c7605553) · `8ceba2ce-6f96-407e-8771-c885c7605553` |
| `xingheng.social` | [软件工程师(J10814)](https://xingheng.zhiye.com/social/detail?jobAdId=52803609-7405-4765-84d4-36b5795d5ee2) · `52803609-7405-4765-84d4-36b5795d5ee2` | [测试工程师(J10874)](https://xingheng.zhiye.com/social/detail?jobAdId=319080a9-ee0f-46a8-ac1c-cb9a02a84162) · `319080a9-ee0f-46a8-ac1c-cb9a02a84162` |
| `chilwee.campus` | [区域经理](https://www.chilwee.com/index/social?recruitNatureType=2) · `9` | [市场推广](https://www.chilwee.com/index/social?recruitNatureType=2) · `8` |
| `chilwee.social` | [物控经理](https://www.chilwee.com/index/social?recruitNatureType=1) · `37` | [区域经理](https://www.chilwee.com/index/social?recruitNatureType=1) · `32` |
| `xupai.social` | 官网无职位 | 官网无职位 |
| `wanxiang.campus` | [产业与政策研究](https://app.mokahr.com/campus-recruitment/wanxiang/144360#/job/3c0169ad-1401-4e8b-84d6-7af0aa34b739) · `3c0169ad-1401-4e8b-84d6-7af0aa34b739`（已过滤） | [监察审计专员](https://app.mokahr.com/campus-recruitment/wanxiang/144360#/job/da652ba4-9cef-44b5-81c8-d4751738930b) · `da652ba4-9cef-44b5-81c8-d4751738930b` |
| `wanxiang.social` | [行政管理](https://www.wanxiang.com.cn/index.php/join) · `32`（已过滤） | [城市设计师](https://www.wanxiang.com.cn/index.php/join) · `8`（已过滤） |
| `wanxiang.social.project` | [人力资源专员](https://jobs.51job.com/all/120791862.html) · `120791862` | [轴承开发工程师](https://jobs.51job.com/all/174390199.html) · `174390199` |
| `highpowertech.campus` | [校园大使](https://highpowertech.zhiye.com/campus/detail?jobAdId=a417c4a8-9325-4729-be1a-1a46de921840) · `a417c4a8-9325-4729-be1a-1a46de921840` | [财务管理岗](https://highpowertech.zhiye.com/campus/detail?jobAdId=c2621342-b9f6-4c10-a456-edbac1074fe1) · `c2621342-b9f6-4c10-a456-edbac1074fe1` |
| `qingtao.campus` | [材料研发工程师-内蒙古乌海基地](https://xym.51job.com/wechat/vuectmjobs/#/detail?JobID=7f6ba771-6ab3-43a5-b1dd-9e0fe0c58a9f&id=0028DF36-950D-4BBB-A133-81A8AD129500) · `173936010` | [电芯研发工程师](https://xym.51job.com/wechat/vuectmjobs/#/detail?JobID=445758dd-d67e-427f-8ece-4ddc24ffec05&id=0028DF36-950D-4BBB-A133-81A8AD129500) · `173561096` |
| `shoto.social` | [国际市场储能销售工程师](https://www.shuangdeng.com.cn/view-3046-22013.html) · `3046-22013`（已过滤） | [国际市场储能销售工程师](https://www.shuangdeng.com.cn/view-3046-22013.html) · `3046-22013`（已过滤） |
| `highstar.campus` | [海外客户经理（2027届）(J10934)](https://highstar.zhiye.com/campus/detail?jobAdId=caa92a97-dd12-41f1-ba72-655d688252b0) · `caa92a97-dd12-41f1-ba72-655d688252b0` | [研发工程师（2027届）(J10914)](https://highstar.zhiye.com/campus/detail?jobAdId=384321b7-d4be-454d-a35e-ce5f5066f27b) · `384321b7-d4be-454d-a35e-ce5f5066f27b` |
| `highstar.social` | [广东海四达-成本专员(J10708)](https://highstar.zhiye.com/social/detail?jobAdId=df505d17-7c16-466e-8dc9-b90fd5e9448d) · `df505d17-7c16-466e-8dc9-b90fd5e9448d` | [项目经理](https://highstar.zhiye.com/social/detail?jobAdId=37e1d63d-418e-4d73-9d8a-86f0ed5b93c6) · `37e1d63d-418e-4d73-9d8a-86f0ed5b93c6` |
| `sungrow.campus` | [技术营销工程师-欧洲 Technical Sales Coordinator](https://app.mokahr.com/campus-recruitment/sungrow/94416#/job/47fedc52-88a4-4736-bb0e-73713e776846) · `47fedc52-88a4-4736-bb0e-73713e776846`（已过滤） | [PE工程师](https://app.mokahr.com/campus-recruitment/sungrow/94416#/job/f72115c9-3079-41f3-92bb-c2d25cb7da17) · `f72115c9-3079-41f3-92bb-c2d25cb7da17` |
| `sungrow.social` | [电气高级工程师（充电桩）](https://app.mokahr.com/social-recruitment/sungrow/94415#/job/d779baea-a99d-4447-bd29-da5a892bc9f8) · `d779baea-a99d-4447-bd29-da5a892bc9f8` | [物控工程师(生产中心）](https://app.mokahr.com/social-recruitment/sungrow/94415#/job/13d0e9aa-0d20-49cf-aeec-b95b65f7f339) · `13d0e9aa-0d20-49cf-aeec-b95b65f7f339`（已过滤） |
| `hyperstrong.campus` | [Commercial Assistant](https://campus.51job.com/hyperstrong2027/job.html) · `173516983` | [硬件工程师（控制硬件方向）](https://campus.51job.com/hyperstrong2027/job.html) · `173517016` |
| `hyperstrong.social` | [系统集成工程师](https://app.mokahr.com/social-recruitment/hyperstrong/135909#/job/a9bb0cb1-34d4-4b16-9468-f50997abd02f) · `a9bb0cb1-34d4-4b16-9468-f50997abd02f` | [电芯规划工程师（IE)](https://app.mokahr.com/social-recruitment/hyperstrong/135909#/job/79a3827a-d160-4398-b435-a1df3f374fba) · `79a3827a-d160-4398-b435-a1df3f374fba` |
| `chint-energy.campus` | [正泰新能源2027届校招--新能源电气工程师（英语）](https://campus.chint.com/campus-recruitment/chint/40745/#/job/29557cfa-63f4-4f1e-b4b3-02d7cc995f64) · `29557cfa-63f4-4f1e-b4b3-02d7cc995f64` | [正泰新能源2027届校招--厌氧副操（黄冈）](https://campus.chint.com/campus-recruitment/chint/40745/#/job/1df5f5a6-07ed-4b56-ba9e-1273f13105eb) · `1df5f5a6-07ed-4b56-ba9e-1273f13105eb` |
| `chint-energy.social` | [储能电气工程师](https://social.chint.com/social-recruitment/chint/40744/#/job/b9afa2b5-6b86-448b-8c83-5a33eb187556) · `b9afa2b5-6b86-448b-8c83-5a33eb187556`（已过滤） | [ITBP-TMS](https://social.chint.com/social-recruitment/chint/40744/#/job/0b89c6cf-d288-4aa7-85ef-4f477997303c) · `0b89c6cf-d288-4aa7-85ef-4f477997303c`（已过滤） |
| `goodwe.campus` | [国际法务专员（2027届校招）](https://wecruit.hotjob.cn/SU630a3a0e2f9d2406b4f6c5f1/pb/posDetail.html?postId=6af2c2ffe71196a618e7d78f&postType=campus) · `6af2c2ffe71196a618e7d78f` | [国际订单管理专员](https://wecruit.hotjob.cn/SU630a3a0e2f9d2406b4f6c5f1/pb/posDetail.html?postId=6a7edeab43154813049b68b2&postType=campus) · `6a7edeab43154813049b68b2` |
| `goodwe.social` | [结构工艺工程师-系统集成](https://wecruit.hotjob.cn/SU630a3a0e2f9d2406b4f6c5f1/pb/posDetail.html?postId=6b0eaa67a7d983ea54081622&postType=society) · `6b0eaa67a7d983ea54081622` | [Sales](https://wecruit.hotjob.cn/SU630a3a0e2f9d2406b4f6c5f1/pb/posDetail.html?postId=67db654f1c240e188717056f&postType=society) · `67db654f1c240e188717056f`（已过滤） |
| `growatt.social` | [日本售前技术工程师](https://www.growatt.com/about/join-us?page=1) · `005bfb6385f540f308326531e77d9a4c6a8daa83b42e34cc84e1e60e15d427ff` | [DSP软件工程师](https://www.growatt.com/about/join-us?page=3) · `00969d7c5d83e246d10583a8ac13106544f14a8b4d0232b190a903b176c076b4` |
| `ecoflow.campus` | [【日常实习】国际运输实习生](https://jobs.ecoflow.com/602892/position/7714532455307233546/detail) · `7714532455307233546` | [【日常实习】人力资源实习生](https://jobs.ecoflow.com/602892/position/7644528397095913791/detail) · `7644528397095913791` |
| `ecoflow.social` | [电池测试工程师](https://jobs.ecoflow.com/index/position/7712044770361100586/detail) · `7712044770361100586` | [软件产品经理](https://jobs.ecoflow.com/index/position/7457367140762339647/detail) · `7457367140762339647` |
| `ztt.campus` | [机械类](https://campus.51job.com/ztt/positions.html) · `173435947` | [职能类](https://campus.51job.com/ztt/positions.html) · `173436582` |
| `ztt.social` | [生产技师](https://www.ztt.cn/job/show-12.html) · `12` | [销售经理](https://www.ztt.cn/job/show-19.html) · `19`（已过滤） |
| `huayou.campus` | [安环体系助理工程师(015498)](https://wecruit.hotjob.cn/SU6465f3d9bef57c0907f3bb58/pb/posDetail.html?postId=6b07cc2c80d178ea73b66d31&postType=campus) · `6b07cc2c80d178ea73b66d31`（已过滤） | [大专生校招投递通道(010581)](https://wecruit.hotjob.cn/SU6465f3d9bef57c0907f3bb58/pb/posDetail.html?postId=6a01270ee49e0e559f635a67&postType=campus) · `6a01270ee49e0e559f635a67`（已过滤） |
| `huayou.social` | [安环综合主管工程师(015483)](https://wecruit.hotjob.cn/SU6454b39dbef57c46af0e7d3b/pb/posDetail.html?postId=6b07d03ee71196a618f71213&postType=society) · `6b07d03ee71196a618f71213` | [仓管员](https://wecruit.hotjob.cn/SU6454b39dbef57c46af0e7d3b/pb/posDetail.html?postId=666f900f1c240e092ee11154&postType=society) · `666f900f1c240e092ee11154` |
| `huayou.blue-collar` | [生产操作工(005381)(005400)](https://wecruit.hotjob.cn/SU6454b39dbef57c46af0e7d3b/pb/posDetail.html?postId=6556d3c01eb805776c9ad4b5&postType=intern) · `6556d3c01eb805776c9ad4b5` | [有色产业集团-生产操作工](https://wecruit.hotjob.cn/SU6454b39dbef57c46af0e7d3b/pb/posDetail.html?postId=6641a7821c240e071a36a0a8&postType=intern) · `6641a7821c240e071a36a0a8` |
| `ronbay.campus` | [制程工程师(J12404)](https://ronbay.zhiye.com/campus/detail?jobAdId=6fb5187d-64c1-483f-b342-b87aaad751b3) · `6fb5187d-64c1-483f-b342-b87aaad751b3` | [运营专员(J10762)](https://ronbay.zhiye.com/campus/detail?jobAdId=e5d44223-75dd-4c9c-ae34-2cdde570c41d) · `e5d44223-75dd-4c9c-ae34-2cdde570c41d` |
| `ronbay.social` | [仪控工程师（工程装备开发所）(J11883)](https://ronbay.zhiye.com/social/detail?jobAdId=0049189c-1e9f-4f50-b181-8847c43d5809) · `0049189c-1e9f-4f50-b181-8847c43d5809` | [磷酸锰铁锂装备工程师](https://ronbay.zhiye.com/social/detail?jobAdId=63789e11-3e7a-4e00-a511-ef2d8f49b41c) · `63789e11-3e7a-4e00-a511-ef2d8f49b41c` |
| `easpring.campus` | [工艺工程师（博士）](https://app.mokahr.com/campus-recruitment/easpring/102152#/job/361c8623-cd64-4e4f-a90e-3e52ea2ef9c9) · `361c8623-cd64-4e4f-a90e-3e52ea2ef9c9` | [工艺工程师（芬兰）](https://app.mokahr.com/campus-recruitment/easpring/102152#/job/3b51fbe4-91ab-42c7-8f7c-90d94d2359ba) · `3b51fbe4-91ab-42c7-8f7c-90d94d2359ba`（已过滤） |
| `cxtc.social` | [证券事务专员](https://cxtc.zhiye.com/social/detail?jobAdId=3214ddb0-2e08-4276-8c36-8f003ef8d610) · `3214ddb0-2e08-4276-8c36-8f003ef8d610` | [法务专员](https://cxtc.zhiye.com/social/detail?jobAdId=308f2674-aa1c-4435-8e46-1568d80f3f96) · `308f2674-aa1c-4435-8e46-1568d80f3f96` |
| `cxtc.campus` | [安全工程师](https://campus.51job.com/cxtc2027/job.html?company=05) · `173327482` | [机械结构设计工程师（厦门）](https://xyz.51job.com/external/apply.aspx?ctmid=8893084&jobid=174149023) · `174149023` |
| `cngr.campus` | [2027届法务与合规管培生](https://wecruit.hotjob.cn/SU61ebbdfdbef57c632beecbc5/pb/posDetail.html?postId=6b092071e71196a618f7f5ea&postType=campus) · `6b092071e71196a618f7f5ea` | [2027届市场营销类管培生](https://wecruit.hotjob.cn/SU61ebbdfdbef57c632beecbc5/pb/posDetail.html?postId=6a7ed83f43154813049b64fc&postType=campus) · `6a7ed83f43154813049b64fc` |
| `cngr.social` | [电气工程师](https://wecruit.hotjob.cn/SU61ebbdfdbef57c632beecbc5/pb/posDetail.html?postId=6b0fc873a7d983ea5408c90a&postType=society) · `6b0fc873a7d983ea5408c90a` | [叉车工](https://wecruit.hotjob.cn/SU61ebbdfdbef57c632beecbc5/pb/posDetail.html?postId=6afbbf3ee71196a618ee8747&postType=society) · `6afbbf3ee71196a618ee8747` |
| `desay-hunan.campus` | 官网无职位 | 官网无职位 |
| `btrchina.campus` | [管培生](https://btrchina.zhiye.com/campus/detail?jobAdId=f5aaaa07-aed0-4d81-9be1-7456e690919f) · `f5aaaa07-aed0-4d81-9be1-7456e690919f` | [研发工程师（三元）](https://btrchina.zhiye.com/campus/detail?jobAdId=f0431c5d-dff1-4b2c-b06d-f855e1beb075) · `f0431c5d-dff1-4b2c-b06d-f855e1beb075` |
| `btrchina.social` | [人造石墨研发（储能）](https://btrchina.zhiye.com/social/detail?jobAdId=e6fff57d-370b-4b17-9912-2becb71394b8) · `e6fff57d-370b-4b17-9912-2becb71394b8` | [生产主管（石墨化方向）](https://btrchina.zhiye.com/social/detail?jobAdId=55699e43-57db-43c1-9f0e-5694123a3ed3) · `55699e43-57db-43c1-9f0e-5694123a3ed3` |

<details>
<summary>两轮 Worker 任务 ID 和本地验收批次</summary>

按批次进入本地 `var/research/new-energy/runs/` 后可找到各来源的验收库。任务类型为 `source.sync`，从父任务可以追溯实际扫描和每条已入库职位的观察记录。

| 来源 | 首轮任务 ID | 次轮任务 ID | 验收批次 |
| --- | --- | --- | --- |
| `catl.campus` | `01a236b3-8095-7cd4-b342-d4b7cf73ca0e` | `01a236b4-ed79-7850-a1bd-9ba156d8b839` | `merged-final` |
| `catl.social` | `01a236cd-acad-7fc9-ba2b-928c5333a665` | `01a236d9-c53b-7914-821b-1c2080548e7f` | `verified-official-bodies` |
| `atl.intern` | `01a2368a-dae7-7c17-8548-b3077484524a` | `01a2368a-eb05-7b11-ac93-7c3001138e21` | `pilot` |
| `atl.campus` | `01a2368a-dae7-7354-97a1-102ab9de3acb` | `01a2368b-c9bc-713c-bdaa-77e671951277` | `pilot` |
| `atl.social` | `01a2368e-b5a4-7913-a274-b835d4eacfa7` | `01a23691-4322-7cce-a779-560a9a8b023e` | `pilot-fix` |
| `ampace.intern` | `01a23691-dd73-7d04-861d-c7cd5ad44468` | `01a23691-de24-7f0f-bbd3-603b0b1fd7d6` | `dayee2` |
| `ampace.campus` | `01a2368d-08a6-7481-83e1-98317ad21e40` | `01a2368d-c585-72e2-adeb-91b4ec8d1ec5` | `dayee` |
| `ampace.social` | `01a23691-dd73-753f-8e38-d6eff00414fe` | `01a23698-840a-7e76-bd71-c8371fb3a8cb` | `dayee2` |
| `sunwoda.intern` | `01a2368a-dae8-7d3f-af47-cac29144734e` | `01a2368a-deec-7d62-b35f-05b78c49ed0d` | `pilot` |
| `sunwoda.campus` | `01a2368d-5ce1-7700-aef6-533b36b1ef9d` | `01a2368e-4476-72ed-84d0-51c0b35c7496` | `pilot-fix` |
| `sunwoda.social` | `01a2368d-5ce3-70ec-a55b-e130da2e5ec0` | `01a2368d-751b-7e76-8d72-6da91d582363` | `pilot-fix` |
| `cosmx.campus` | `01a2368c-04fb-7ddf-bf7c-61deb5bb933b` | `01a2368c-1920-7836-b058-2ab57ea508d8` | `wave1` |
| `cosmx.social` | `01a2368c-0606-7c22-94e9-971f07fc3361` | `01a2368c-1dfe-7107-a84f-0ad1d17ca033` | `wave1` |
| `eve.campus` | `01a2368d-73eb-75df-9792-e35321bc415e` | `01a2368f-3de7-7ab4-a426-17552757a7d8` | `dayee` |
| `eve.social` | `01a236a8-1feb-767f-b112-cfd39cdcad4d` | `01a236b2-cf27-73ec-88cb-639b1bca314f` | `resumed-atl` |
| `eve.staff` | `01a23691-e4c7-7125-bcd2-c1b53864c46e` | `01a23692-c707-751e-b54d-1172d27e2dc1` | `dayee2` |
| `gotion.intern` | `01a2368b-9b85-7e3a-b6fc-5ee3e8bddea6` | `01a2368b-9f8a-70d6-926a-6f7d514bb98d` | `wave1` |
| `gotion.campus` | `01a2368b-9b83-7066-86fd-f4ead8aa8254` | `01a2368c-116d-79c2-9cb2-04b6db7bcf3a` | `wave1` |
| `gotion.social` | `01a2368f-2b33-7d61-8d02-a86bf47c1854` | `01a2368f-6a55-7776-b02b-45b5849766ec` | `wave2` |
| `envision-energy.intern` | `01a2369b-fb5c-71fb-af74-0688238007f1` | `01a2369c-5109-7c25-afd6-0f197a1bff5b` | `wave6` |
| `envision-energy.campus` | `01a236a8-1fb6-78ba-ba8f-a6c5cb946a87` | `01a236aa-f005-70ee-ad42-af34d82f0e3d` | `resumed-atl` |
| `envision-energy.social` | `01a2369f-41f1-7250-9874-c77f89fdd321` | `01a2369f-65ac-7370-942c-1ffe2763da29` | `social-verified-country` |
| `hithium.campus` | `01a236a8-1fac-7301-a1ab-4f914d745361` | `01a236b0-35a3-74f2-85a7-ba8b46b6752d` | `resumed-atl` |
| `hithium.social` | `01a236aa-624c-7905-bb07-a3876385882f` | `01a236b4-3365-7f47-b5b7-56cbd8bd5985` | `resumed-cities` |
| `liwinon.intern` | `01a2368b-fd13-7d3b-b090-04ac08a25dce` | `01a2368c-00c5-7958-bfa1-18a0ac93e9f8` | `wave1` |
| `liwinon.campus` | `01a2368b-fe1d-71f2-b9ba-58248b6dd601` | `01a2368c-01fa-7655-9881-b942fab6bf6c` | `wave1` |
| `liwinon.social` | `01a2368c-0085-783b-988a-f6363567dd96` | `01a2368c-0476-704f-8452-003793a9134c` | `wave1` |
| `calb.intern` | `01a2368b-9b8c-7d15-9257-7390c77b0628` | `01a2368b-9fa3-709b-a23e-dbd7391b9606` | `wave1` |
| `calb.campus` | `01a2368b-9b80-7cc9-a492-eca920f3139f` | `01a2368b-a83e-7f74-ba06-fa3c135e3481` | `wave1` |
| `calb.social` | `01a236a1-9b60-758c-a565-b1187596148b` | `01a236a1-bd42-7efa-8e7d-af20acdad62d` | `blue` |
| `svolt.campus` | `01a2368b-a692-7541-9be1-cb5f5b1ad6cd` | `01a2368b-ce45-7515-8f4e-36c73539984e` | `wave1` |
| `svolt.social` | `01a2368b-bad4-7fd5-bec3-eedef4ab0dbc` | `01a2368b-cae6-7851-995e-fb094a0e0b39` | `wave1` |
| `farasis.intern` | `01a2368b-de58-7c11-a1e2-9672ad984647` | `01a2368b-e226-7a88-9b0f-2010d2ebeec5` | `wave1` |
| `farasis.campus` | `01a2368b-e184-7711-893b-4482d043dbb2` | `01a2368b-e5cb-7aab-a19b-35f9cde86b5d` | `wave1` |
| `farasis.social` | `01a2368b-e656-7ed1-bb3e-d6627c927256` | `01a2368b-eeea-7014-8ed0-c96c762b1d3f` | `wave1` |
| `lishen.campus` | `01a236a1-790b-7153-92ec-97715e5a3455` | `01a236a1-79d2-7872-8779-f6a5d3b7156f` | `wave3` |
| `lishen.social` | `01a236a1-9a64-7e63-9461-3b194a36bf59` | `01a236a1-a67d-7f28-bd79-3aaad5b15027` | `wave3` |
| `changhong-energy.campus` | `01a2369e-fa7b-796a-b71f-bc2d6a6eda61` | `01a2369f-5a14-7b09-accf-a0ae6418a5f6` | `wave7` |
| `changhong-energy.social` | `01a2369e-fa40-7c92-a828-46ab9453e51f` | `01a2369f-0f7a-7b0a-9312-14280229b95b` | `wave7` |
| `fegroup.intern` | `01a2369b-fb97-7f6f-8b10-1d4ef3ecb826` | `01a2369c-36b0-71de-aeef-7dfdd14f8b89` | `wave6` |
| `fegroup.campus` | `01a2369b-fb65-7c14-b458-8a4c4a685e69` | `01a2369c-e6db-7a0f-bf76-687f90d70f38` | `wave6` |
| `fegroup.social` | `01a2369c-4bfd-73dc-a615-ce1a482045da` | `01a236a0-22bc-7c7f-a871-d0f7aa494370` | `wave6` |
| `welion.social` | `01a2368f-a1e2-7953-b397-3ef08a413070` | `01a2368f-ac3b-776c-914d-004e0d6362c2` | `native` |
| `xingheng.intern` | `01a2368b-e962-7c18-b61e-a13ce25dbdd6` | `01a2368b-ed27-7cd3-be64-d212f67f026a` | `wave1` |
| `xingheng.campus` | `01a2368b-f0f1-78c5-95a7-a6a0e1c92171` | `01a2368b-f98a-75b9-87eb-d53713d2afc8` | `wave1` |
| `xingheng.social` | `01a2368b-f0ee-712d-9c11-238e1efe6a9c` | `01a2368b-f5c3-7dfa-aa54-37832aa4ea65` | `wave1` |
| `chilwee.campus` | `01a23696-93df-74fd-b53e-8bfdb07c9f59` | `01a23696-970e-7060-abc1-c13e263b4213` | `native` |
| `chilwee.social` | `01a23696-93df-70b2-863e-f0445dc41f3b` | `01a23696-9729-7566-9335-b4d73bf94184` | `native` |
| `xupai.social` | `01a2369c-96ec-7ef8-8bb9-0d11c492e04a` | `01a2369c-9d99-78ea-bfe8-7cdd3e0302fd` | `native` |
| `wanxiang.campus` | `01a23693-dd1b-7f83-8c82-6627a4e6bc15` | `01a23694-2554-7582-bea8-d78ffd5ab500` | `wave3` |
| `wanxiang.social` | `01a236ad-bfa0-7bbc-b8b8-2e4d0e0b76f9` | `01a236ad-cfc7-77bf-bb0d-1a0e293cfbb0` | `verified` |
| `wanxiang.social.project` | `01a236ad-bfbd-7d8b-928a-32afabd8a802` | `01a236b1-ecb5-76dd-a98c-8eb046cd182a` | `verified` |
| `highpowertech.campus` | `01a2368c-339f-7adf-88c8-d023cbbc17ac` | `01a2368c-385b-742b-97d9-52442ff047ba` | `wave1` |
| `qingtao.campus` | `01a236a7-90d3-78f2-a398-b6b4f02efea2` | `01a236a7-bfcf-7b3e-9fe3-949be355a351` | `validated` |
| `shoto.social` | `01a2369a-c06d-7e73-b5b4-4c459667b704` | `01a2369a-c4b3-77dc-b189-af1bb0968f97` | `html2` |
| `highstar.campus` | `01a2368c-1035-746a-a56a-7abb76af09cd` | `01a2368c-14ba-7668-82e5-49a55111b01d` | `wave1` |
| `highstar.social` | `01a2368c-17f0-7469-afbb-cf70dc2041ea` | `01a2368c-2066-7184-a13d-0092ef564c19` | `wave1` |
| `sungrow.campus` | `01a236a7-f59e-782d-9fb1-23f212280949` | `01a236ac-17af-789a-a94c-ede534459c19` | `continuation` |
| `sungrow.social` | `01a236b9-ac2a-700a-94e7-3dcbe5a04fd7` | `01a236ba-3e1d-7067-96a6-0afea5ffe386` | `labeled-regions` |
| `hyperstrong.campus` | `01a236a5-243f-79e1-8579-6d69e21ca056` | `01a236a5-29da-7875-b005-594531f162b0` | `brochure` |
| `hyperstrong.social` | `01a23693-dd1c-724f-a7e7-1a20ecd77dbb` | `01a23696-1349-715b-b120-46cd339bfb3f` | `wave3` |
| `chint-energy.campus` | `01a236a1-19fc-7b72-a0d5-b923f46cf7c1` | `01a236a2-57fb-702f-aacd-7303132a5bc0` | `chint-scoped` |
| `chint-energy.social` | `01a236a3-e918-7cb9-b1f2-40b14918786d` | `01a236a4-8f73-7595-96fd-4b9ca0eb66f6` | `chint-social-retest` |
| `goodwe.campus` | `01a23691-dd73-733e-b92e-3bde8c3038c7` | `01a23692-8874-73f8-a296-05b5ef24dd22` | `dayee2` |
| `goodwe.social` | `01a23691-dd8b-761f-8e9b-ab203407b6e3` | `01a23696-f6c1-7b72-9236-c7d563f3f783` | `dayee2` |
| `growatt.social` | `01a23699-a261-7160-9250-c216b16c99f6` | `01a23699-aada-7f29-8fc5-85b65c68dd21` | `native2` |
| `ecoflow.campus` | `01a2368b-d60a-71be-8a5d-553ca3844570` | `01a2368b-f1f0-74c9-b818-6403966616ab` | `wave1` |
| `ecoflow.social` | `01a2368b-d60e-7032-99bf-1326c851cd0f` | `01a2368b-fa68-78d1-b940-37d6da682f6b` | `wave1` |
| `ztt.campus` | `01a23699-4a80-7f95-89fc-8fc8076d75cf` | `01a23699-4f0f-7dbb-8914-8ffc15745c9c` | `html` |
| `ztt.social` | `01a2369a-c06e-71ac-91cc-af5966e817a7` | `01a2369a-cb92-7efb-8e88-3067e4c7266f` | `html2` |
| `huayou.campus` | `01a2368d-08a8-7ad6-9f92-afcd9e9f79a9` | `01a23690-26fa-78e5-9e82-cebde42e98ed` | `dayee` |
| `huayou.social` | `01a23691-dd7b-7648-ac07-a8a8b08f1774` | `01a23694-813e-7389-8c45-9d12acff6f9c` | `dayee2` |
| `huayou.blue-collar` | `01a2368d-08bd-76a7-8289-6e04f2e5d478` | `01a2368d-4c2b-7be0-8857-867f330b5611` | `dayee` |
| `ronbay.campus` | `01a2368c-26b7-77bf-b2b6-e37f888944db` | `01a2368c-5e2f-7241-80e8-38d7a10a6201` | `wave1` |
| `ronbay.social` | `01a2368c-2eee-77b6-a505-b61470e0121d` | `01a2368c-3b03-7da9-b36a-267e8cc4bee0` | `wave1` |
| `easpring.campus` | `01a23693-dd18-7668-a50c-f54625ebbc10` | `01a23696-aca7-7a4e-bd03-c1e6140ce9a4` | `wave3` |
| `cxtc.social` | `01a2368c-1f68-7fa8-9862-47243d800bf3` | `01a2368c-237a-73bd-88c4-43e6b7dba486` | `wave1` |
| `cxtc.campus` | `01a23699-094e-7302-98e2-2041145ffb33` | `01a23699-696c-7d53-95c7-7f339e10579c` | `verified` |
| `cngr.campus` | `01a23692-9ca2-7ed2-83a3-ce41d9a48ecb` | `01a23692-face-7f82-b381-491a22c7c733` | `dayee2` |
| `cngr.social` | `01a23692-385b-7120-8b7a-215f03a96fd2` | `01a2369d-56c2-72a8-a0a6-27f8aa333c90` | `dayee2` |
| `desay-hunan.campus` | `01a236a4-dcdd-72d1-b2f0-fc7ad59e296b` | `01a236a4-ead3-7f09-9849-0e333b2e1c8b` | `verified` |
| `btrchina.campus` | `01a2368c-0834-79cd-b115-81a9890f9006` | `01a2368c-0cd6-7651-b5bf-137cc99365e3` | `wave1` |
| `btrchina.social` | `01a2368c-084e-7606-ad05-5ab40e672b5b` | `01a2368c-0d39-7c20-b5a7-d3dd52efed18` | `wave1` |

</details>
