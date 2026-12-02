# 第二批半导体全量同步验收

日期：2026-12-02。接入华虹集团、中微公司、长电科技、紫光展锐、豪威集团、澜起科技、海光信息、寒武纪。行业包保持 `semiconductor@0.1.0`，共十家公司、三十个逻辑渠道、二十四个物理来源；本批新增十八个已核实来源，六个未核实逻辑渠道禁用并说明原因。

## 运行方式

使用 `createFirstPartySourceComposition()` 默认装配、生产 `JobSyncService`、HTTP/浏览器采集、限流及 SQLite 仓储。在线数据库通过 SQLite backup API 制作一致性备份，保留真实个人资料筛选规则，各公司内部串行全量同步，不采样、不覆盖在线用户配置。

真实证据留在忽略的 `var/research/semiconductor-wave2/`。全量记录为 `acceptance-1796209788779/summary.json`；长电社招解析修复及澜起校园网络失败重验收记录为 `acceptance-1796210810358/summary.json`。后者替换同来源失败记录，不以其他来源成功替代失败。

## 各来源结果

| 来源 | 页数 | 发现 | 入库 | 意向外 | 非国内 | 地域未知 | 缺正文跳过 | 覆盖 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| amec.campus | 6 | 163 | 145 | 14 | 0 | 2 | 2 | partial |
| amec.intern | 1 | 18 | 4 | 14 | 0 | 0 | 0 | complete |
| amec.social | 10 | 279 | 140 | 139 | 0 | 0 | 0 | complete |
| cambricon.campus | 2 | 45 | 43 | 2 | 0 | 0 | 0 | complete |
| cambricon.intern | 2 | 10 | 6 | 4 | 0 | 0 | 0 | complete |
| cambricon.social | 2 | 58 | 51 | 1 | 0 | 5 | 1 | partial |
| huahong.campus | 3 | 80 | 69 | 11 | 0 | 0 | 0 | complete |
| hygon.social | 5 | 118 | 106 | 10 | 0 | 2 | 0 | complete |
| jcet.campus | 1 | 40 | 29 | 11 | 0 | 0 | 0 | complete |
| jcet.social | 2 | 194 | 38 | 21 | 0 | 0 | 135 | partial |
| montage.campus | 1 | 0 | 0 | 0 | 0 | 0 | 0 | complete |
| montage.social | 1 | 9 | 4 | 0 | 5 | 0 | 0 | complete |
| omnivision.campus | 4 | 79 | 73 | 6 | 0 | 0 | 0 | complete |
| omnivision.intern | 1 | 0 | 0 | 0 | 0 | 0 | 0 | complete |
| omnivision.social | 8 | 156 | 48 | 108 | 0 | 0 | 0 | complete |
| unisoc.campus | 8 | 88 | 80 | 8 | 0 | 0 | 0 | complete |
| unisoc.intern | 2 | 14 | 4 | 10 | 0 | 0 | 0 | complete |
| unisoc.social | 41 | 490 | 391 | 97 | 1 | 1 | 0 | complete |

所有来源 isolated=0，入库 ID 唯一，正文非空。零岗位渠道来自已核实成功协议，不是网络或解析失败的降级结果。原始列表分页完整性在 Moka 类别分流前验证；表中发现数为当前逻辑渠道数。

## 允许的缺正文警告

- 中微校招：2 个；寒武纪社招：1 个；长电社招：135 个。三者均明确报告 `missing_official_body`，运行及覆盖状态为 partial，不宣称无警告完整覆盖。
- 长电列表为 150+44，共 194 个唯一 ID，逐条读取全部官方详情。只有 59 个有职责或资格正文，其中 38 个符合既有个人意向，21 个意向外。其余 135 个职责与资格章节为空，官网人才理念/无歧视模板不充当正文。
- 缺正文保留已见 ID 和既有职位观察，不新增空正文占位记录；absenceReliable=false，不执行缺失关闭。仅此用户批准的例外通过验收，其他错误仍失败。
- 中微空正文 ID 为 `12d1eec1-df78-487a-b787-72bb533d477a`、`7ec16b3b-bb49-477f-a947-e1b3b7b98621`；寒武纪为 `d99997d7-e4cf-4c45-99e5-df7d51c08dc0`。默认装配重验收仍分别发现 163/58 个岗位并跳过 2/1 个，ID 及 skip 事件保存在 `missing-ids-final.jsonl`。

## 数据与设置

两轮备份验收均确认既有设置与既有公司渠道开关未变化，`quick_check=ok`、`foreign_key_check` 无异常。验收不重启在线服务、不改变 Huawei 或其他公司开关，不修改任何既有版本号。

## 工程门禁

十家公司的本地 PNG、SVG、ICO 全部由真实浏览器成功解码，别名复用同一媒体键。十八个来源的结果、过滤计数平衡、入库身份唯一性、空正文检查及缺正文 ID 审计通过；证据为 `accepted-evidence.json`，临时审计命令退出 0。

先执行全仓套件，修复失败后重跑受影响文件或仍失败的用例；其余未受修改影响的通过证据复用。下表按当前独立用例计数，不累加重复执行次数。

| 门禁 | 当前用例 | 最终结果与证据 |
| --- | ---: | --- |
| 单元测试 | 976 | 全量 127 文件通过，`check-final.log`；目录默认支持状态补充断言通过，浏览器调度 7 用例重跑通过。 |
| 集成测试 | 256 | 全量 41 文件覆盖；原猎聘浏览器清理 hook 超时修复后，该文件完整 9 用例及清理通过，见 `integration-serial.log`、`integration-repaired.log`。 |
| 端到端测试 | 79 | 全量 29 文件覆盖；初始化数量及快手真实 Chromium 退出预算修复后，两文件完整 4 用例通过，见 `e2e-serial.log`、`e2e-repaired.log`。 |
| Playwright | 171 | 原全量运行及失败文件重跑覆盖全部用例；页面清单与核心流程重跑 44 用例通过，余下失败及受影响交互最后 6 用例全部通过，见 `browser.log`、`browser-repaired-files.log`、`browser-final-files.log`、`browser-remaining.log`。 |
| 架构测试 | 5 | 架构模型、生成物一致性及真实浏览器验收通过，见 `architecture-test-final.log`、`architecture-check-final.log`、`architecture-browser.log`。 |
| 默认 online 门禁 | 67 | 33 文件默认跳过，命令退出 0；不记作通过，也不代替本批十八个来源的真实全量验收，见 `online-default.log`。 |

全仓格式、ESLint、模块边界、类型及文档检查通过。类型检查在浏览器夹具退出后串行执行，避免读取正在生成的 Next 类型；最终证据为 `final-typecheck.log`、`final-format.log`，全仓 Lint/边界证据在 `final-engineering.log`，其后修改文件的 Lint 和格式另行通过。架构生成物通过官方生成器更新，无模块依赖方向或数据所有权变更。

## 回归修复

- 重测试文件并发限制为 2，真实 PDF 和 Chromium 清理保留完整执行、成功输出及关闭断言，按实际生命周期调整测试预算；Windows 链接安全用例使用真实 junction，不跳过安全校验。
- 初始化断言同步当前默认组合的 42 家公司、127 个物理来源；分页查找不固定腾讯所在页号，隐藏的窄屏控件不参与桌面数量与几何断言。
- 页面清单剥离 Next 路由组目录并覆盖扩展页，全部二十个实际页面/附加视图通过真实浏览器验收。
- 来源卡恢复综合健康边框、3px 内侧色轨与浅光晕，1280/768px 来源页无可访问性违规；文本提示挂载时同步已有键盘焦点，防止水合前首次聚焦丢失。
- 跨刷新通知测试先通过真实客户端交互确认水合，再写入一次性通知；生产恢复逻辑不变。悬停一秒与 120ms 通知退出动画使用受控浏览器时钟，保留延迟、动画、定位、关闭和键盘断言；计时前暂停任务自动刷新。

## 接入边界

新十八个物理来源均为 supported 且默认启用。华虹实习/社招、长电实习、澜起实习、海光实习/校招共六个逻辑渠道尚无核实来源，保留禁用及原因，不宣称已完整覆盖。豪威接入本次官网指向的国内北森门户，不包括海外 Jobvite。
