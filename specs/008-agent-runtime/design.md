# 008 轻量 Agent 运行时设计

> 状态：Implemented

观察器、兼容补记和校验记录共享账本失败分类及请求身份。（OPS-018、OPS-020、OPS-021）

## 运行与输出

common 提供 ModelClient、Runner、Schema 与纯业务输出校验接口，业务模块拥有 Prompt 与工具声明。外部结果先校验结构再核对证据与业务不变量；最多一次纠正，共享时间、步数、Token 和费用预算。未授权工具、越界输入或持续无效输出以明确分类结束。

## 身份、授权与恢复

Runner 在当前运行内按轮保存模型的工具调用、原始参数与对应结果。适配器将每一轮编码为模型发起调用和工具返回结果的原生消息。输出纠正只携带已有证据。运行结束即释放正文，账本继续仅保存脱敏摘要。

定义内容哈希包含提示词、输入输出契约、工具和执行限制。普通运行不保存或复用输出正文。仅显式任务步骤按任务、步骤、资源、模型和输入身份恢复；失败提交可沿用本步骤成功结果。Skill 正文按需经授权工具读取，变更影响恢复身份。[ADR-0060](../../docs/adr/0060-content-based-execution-identity.md)、[ADR-0067](../../docs/adr/0067-scoped-agent-recovery.md)

## 协议与计费

用户消息按输出契约、业务输入、可选纠正信息的顺序序列化。供应商回退到 JSON 对象或纯文本模式时，模型仍可从消息中取得完整 Schema。

适配器按实例缓存结构化输出协商，保留 OpenAI 兼容与 Anthropic 的真实请求及纠正原因。流式中断保留已经校验的部分用量；未知字段不补零。按供应商、模型、币种、时段和缓存类别计价，显式单价逐项覆盖，保存当次价格快照。逐请求开始和结束经独立账本登记，账本失败禁止重复调用模型。[ADR-0059](../../docs/adr/0059-model-request-ledger.md)

配置层从 [cc-switch](https://github.com/farion1231/cc-switch/blob/4b71323/src-tauri/src/database/schema.rs) 同步标准美元参考价。[DeepSeek](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 的 V4.1 Flash、1017 和 1214 共用 Flash 计价规则。[GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) 输入超过 272,000 Token 时整次请求使用长上下文价格，定价表预览标准短上下文价格。

## 测试

Anthropic 的终止文本和接收到的用量一起传给 Runner。未解析正文仅用于纠正；拒答和协议错误按原请求失败收尾。

使用假模型验证协议协商、拒绝输出、取消、授权、流式尾帧和恢复；诊断仅公开稳定摘要，内部保留脱敏错误链。在线调用另行显式执行。
