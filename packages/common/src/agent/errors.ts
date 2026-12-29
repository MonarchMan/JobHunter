import type { ModelUsage } from './model-client.js';
import { redactCredentials } from '../logging/redact-credentials.js';
/** Agent 运行错误的稳定分类，用于重试策略和用户提示。 */
export const agentErrorCategories = [
  'rate_limited',
  'temporary',
  'invalid_auth',
  'invalid_request',
  'content_rejected',
  'cancelled',
  'timeout',
  'budget_exceeded',
  'invalid_output',
  'invalid_json',
  'schema_mismatch',
  'evidence_mismatch',
  'tool_error',
  'configuration',
  'storage',
  'cache_race_resolved',
  'unknown',
] as const;

/** 模块使用的类型约束。 */
export type AgentErrorCategory = (typeof agentErrorCategories)[number];

/** 业务校验器未提供独立用户摘要时，按分类兜底，不暴露模型纠正提示。 */
export const outputErrorLabels = {
  invalid_output: '输出校验未通过',
  invalid_json: 'JSON 解析失败',
  schema_mismatch: '输出结构不符',
  evidence_mismatch: '原文引用不匹配',
} as const;

/** 模型返回了内容但未通过输出校验，可在同一次运行中纠正一次。 */
export function isOutputError(category: string): category is keyof typeof outputErrorLabels {
  return Object.hasOwn(outputErrorLabels, category);
}

/** 带分类和可重试标记的 Agent 运行时错误。 */
export class AgentRuntimeError extends Error {
  public readonly category: AgentErrorCategory;
  public readonly retryable: boolean;

  public constructor(
    category: AgentErrorCategory,
    message: string,
    retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'AgentRuntimeError';
    this.category = category;
    this.retryable = retryable;
  }
}

/** message 只含用户摘要，字段路径和操作指令仅供本轮模型纠正。 */
export class AgentOutputError extends AgentRuntimeError {
  public constructor(
    category: keyof typeof outputErrorLabels,
    public readonly validationSummary: string,
    message: string = outputErrorLabels[category],
  ) {
    super(category, message);
    this.name = 'AgentOutputError';
  }
}

/** 模型客户端调用失败时使用的 Agent 错误子类。 */
export class ModelClientError extends AgentRuntimeError {
  /** 已发出的真实请求，即使调用失败也应保留在运行账本中。 */
  public usage?: ModelUsage;
  public constructor(
    category: AgentErrorCategory,
    message: string,
    retryable = false,
    options?: ErrorOptions,
  ) {
    super(category, message, retryable, options);
    this.name = 'ModelClientError';
  }
}

/** 账本写入失败属于本地运行故障，不可误判为网络故障而重复消费。 */
export class ModelRequestPersistenceError extends AgentRuntimeError {
  public constructor(
    public readonly requestId?: string,
    public readonly phase?: 'running' | 'completed',
    options?: ErrorOptions,
  ) {
    super('storage', '模型请求账本保存失败，请检查数据库存储。', false, options);
    this.name = 'ModelRequestPersistenceError';
  }
}

/** 账本失败已决定停止模型调用；诊断中的存储原因不得重新触发租约恢复。 */
export function hasModelRequestPersistenceError(error: unknown): boolean {
  const seen = new Set<Error>();
  while (error instanceof Error && seen.size < 16 && !seen.has(error)) {
    if (error instanceof ModelRequestPersistenceError) return true;
    seen.add(error);
    error = error.cause;
  }
  return false;
}

/** 不可重试的 Agent 边界优先于诊断链中的存储锁忙，避免重复消费模型或工具。 */
export function hasNonRetryableAgentError(error: unknown): boolean {
  const seen = new Set<Error>();
  while (error instanceof Error && seen.size < 16 && !seen.has(error)) {
    if (error instanceof AgentRuntimeError && !error.retryable) return true;
    seen.add(error);
    error = error.cause;
  }
  return false;
}

/** 脱敏并截断错误摘要，避免日志泄露凭据或过长响应。 */
export function sanitizeAgentErrorSummary(summary: string): string {
  return redactCredentials(summary, '[redacted]')
    .replaceAll(/[\r\n\t]+/g, ' ')
    .replaceAll(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 300);
}

/** 将任意异常归一化为 Agent 运行时错误。 */
export function classifyAgentError(error: unknown): AgentRuntimeError {
  if (error instanceof AgentRuntimeError) return error;
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new AgentRuntimeError('cancelled', 'Agent run was cancelled.', false, { cause: error });
  }
  return new AgentRuntimeError('unknown', 'Agent execution failed.', false, { cause: error });
}
