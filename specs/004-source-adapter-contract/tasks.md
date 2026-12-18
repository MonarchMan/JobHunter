# 004 官网来源适配器契约任务

> 状态：Implemented

- [x] **SRC-T001** 定义 metadata、capability、discover/fetch/normalize/health 类型与 Zod Schema。（SRC-001、SRC-002、SRC-003、SRC-004）
- [x] **SRC-T002** 实现 external ID 指纹版本与官方 URL 规范策略。（SRC-005、SRC-006）
- [x] **SRC-T003** 实现错误分类、AbortSignal、超时和响应大小限制的 SourceHttpClient。（SRC-007、SRC-008）
- [x] **SRC-T004** 实现 AdapterRegistry 与启动配置校验。（SRC-001、SRC-Q03）
- [x] **SRC-T005** 建立 healthCheck 公共结果和关键解析信号约定。（SRC-009）
- [x] **SRC-T006** 建立契约测试套件、固定样本格式和敏感内容扫描。（SRC-010、SRC-Q04）
- [x] **SRC-T007** 添加 HTTP、HTML 和浏览器策略选择文档/示例适配器。（SRC-Q01、SRC-Q02）
- [x] **SRC-T008** 为适配器增加外部职位类别到内部大/小标签的映射约定，并将不可识别值归入“其他”。（SRC-011）
- [x] **SRC-T009** 为 partial/unknown completion 增加结构化覆盖诊断，并记录总数、页数、重复 ID、原因和可重试性。（SRC-012）
- [x] **SRC-T010** 实现 Worker 官网浏览器进程复用、请求上下文隔离、失败恢复及退出清理回归。（SRC-013）
- [x] **SRC-T011** 验证重复 ID、页码异常、覆盖诊断和安全停止。（SRC-012）
- [x] **SRC-T012** 回归业务错误伪装为空列表、正常空页、单条内容损坏和渠道视图隔离。（SRC-014）
- [x] **SRC-T013** 统一终页、去重、停滞和缺失证据，补充独立契约预期与分页异常回归。（SRC-015）
- [x] **SRC-T014** 校验来源限流、跳转、请求预算、错误分类与首屏探活。（SRC-016）
- [x] **SRC-T015** 拆分浏览器传输与 JSON 协议，回归增量交付、提前退出、后页异常、整批与流式覆盖一致性。（SRC-017）
- [x] **SRC-T016** 容忍飞书首屏单次空 405 的相同请求重试，并回归连续失败和其他 4xx 不被吞掉。（SRC-018）
