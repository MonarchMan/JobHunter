import {
  AgentRuntimeError,
  ModelClientError,
  withModelMessage,
  type ModelClient,
  type ModelRequestObserver,
} from '@jobhunter/common/agent';
import { canonicalJson } from '@jobhunter/common/domain';
import { z } from 'zod';
import type { AiMessage } from '../ports/ai-sessions.js';
import { aiReplyTimeoutMs, AiReplyConflictError, type AiSessionService } from './service.js';
import { AiReplyContentStream } from './content-stream.js';
import type { AiPromptService } from './prompts/index.js';

const outputSchema = z.object({ content: z.string().trim().min(1).max(20_000) }).strict();

const limits = { inputTokens: 24_000, outputTokens: 4_000, costMicros: 500_000 };

/** 可按账本请求 ID 核对的单次上游尝试。只投影计时和状态，不保留输入或响应。 */
type ReplyAttempt = Readonly<{
  requestId: string;
  model: string;
  statusCode: number | null;
  transportError: string | null;
  firstTokenMs: number | null;
  durationMs: number | null;
}>;

/** 从 Web 请求开始计算回复各阶段的耗时；无对应事件时为 null。 */
export interface AiReplyTiming {
  readonly messageId: string;
  readonly operation: 'send' | 'retry';
  readonly stream: boolean;
  readonly modelStartMs: number | null;
  readonly firstBodyMs: number | null;
  readonly totalMs: number;
  readonly outcome: string;
  readonly attempts: readonly ReplyAttempt[];
}

/** Web 请求内执行 AI 回复；只写独立模型账单，不创建任务或 Agent 运行。 */
export class AiReplyExecutor {
  readonly #active = new Map<
    string,
    { sessionId: string; generation: number; controller: AbortController }
  >();

  public constructor(
    private readonly input: {
      readonly service: AiSessionService;
      readonly prompts: Pick<AiPromptService, 'systemPrompt'>;
      readonly getModel: () => ModelClient | null | Promise<ModelClient | null>;
      readonly saveRequest: ModelRequestObserver['save'];
      readonly observeTiming?: (timing: AiReplyTiming) => void;
    },
  ) {}

  /** 取消当前进程内属于会话的调用；数据库指纹复核负责拒绝已在提交的迟到结果。 */
  public cancelSession(sessionId: string): void {
    for (const active of this.#active.values())
      if (active.sessionId === sessionId) active.controller.abort();
  }

  /** 完整校验后提交正式消息；流式回调只提供临时正文。 */
  public async generate(input: {
    readonly reply: AiMessage;
    readonly signal: AbortSignal;
    readonly stream: boolean;
    readonly request?: { readonly startedAt: number; readonly operation: 'send' | 'retry' };
    readonly onDraft?: ((text: string) => void) | undefined;
  }): Promise<AiMessage> {
    const { reply } = input;
    const previous = this.#active.get(reply.id);
    if (previous && previous.generation >= reply.updatedAt) throw new AiReplyConflictError();
    previous?.controller.abort();
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(aiReplyTimeoutMs);
    const signal = AbortSignal.any([input.signal, controller.signal, timeout]);
    const startedAt = input.request?.startedAt ?? performance.now();
    const elapsed = (): number => Math.round(performance.now() - startedAt);
    let modelStartMs: number | null = null;
    let firstBodyMs: number | null = null;
    let outcome = 'completed';
    const attempts = new Map<string, ReplyAttempt>();
    const publish = (draft: string): void => {
      if (firstBodyMs === null && draft.trim()) firstBodyMs = elapsed();
      input.onDraft?.(draft);
    };
    this.#active.set(reply.id, {
      sessionId: reply.sessionId,
      generation: reply.updatedAt,
      controller,
    });
    try {
      // 1、沿用模型运行时的输入估算规则，超长历史在产生费用前拒绝。
      signal.throwIfAborted();
      const model = await this.input.getModel();
      signal.throwIfAborted();
      if (!model) throw new AgentRuntimeError('configuration', 'AI model not configured.');
      const snapshot = this.input.service.context(reply.sessionId, reply.id);
      const systemPrompt = this.input.prompts.systemPrompt(snapshot.promptId);
      if (
        Math.ceil((systemPrompt.length + canonicalJson(snapshot.value).length) / 4) >
        limits.inputTokens
      )
        throw new AgentRuntimeError('budget_exceeded', 'Conversation input exceeds budget.');
      const contentStream = new AiReplyContentStream();
      // 2、模型请求独立记账，包括协商、失败和已产生的超额用量。
      modelStartMs = elapsed();
      const response = await withModelMessage(reply.id, () =>
        model.complete(
          {
            systemPrompt,
            input: snapshot.value,
            outputSchemaName: 'ai_reply',
            outputJsonSchema: z.toJSONSchema(outputSchema),
            maxOutputTokens: limits.outputTokens,
            tools: [],
            ...(input.stream
              ? {
                  onText: (delta: string) => {
                    if (signal.aborted) return;
                    try {
                      const draft = contentStream.push(delta);
                      if (draft !== null) publish(draft);
                    } catch (error) {
                      throw new ModelClientError(
                        'invalid_output',
                        'AI conversation stream is not valid structured JSON.',
                        false,
                        { cause: error },
                      );
                    }
                  },
                }
              : {}),
          },
          signal,
          {
            save: (record) => {
              if (record.state === 'completed') {
                const { model, statusCode, transportError, firstTokenMs, durationMs } =
                  record.billing;
                // 同一个账本请求可补写分类；日志只保留最终快照，不能把更新当成重发。
                attempts.set(record.id, {
                  requestId: record.id,
                  model,
                  statusCode: statusCode ?? null,
                  transportError: transportError ?? null,
                  firstTokenMs: firstTokenMs ?? null,
                  durationMs: durationMs ?? null,
                });
              }
              this.input.saveRequest(record);
            },
          },
        ),
      );
      signal.throwIfAborted();
      // 3、未知价格不按零计费；供应商返回的实际用量仍受预算限制。
      const usage = response.usage;
      if (
        usage.inputTokens > limits.inputTokens ||
        usage.outputTokens > limits.outputTokens ||
        (usage.estimatedCostMicros !== null && usage.estimatedCostMicros > limits.costMicros)
      )
        throw new AgentRuntimeError('budget_exceeded', 'Conversation usage exceeds budget.');
      if (response.kind !== 'output')
        throw new AgentRuntimeError('invalid_output', 'AI conversation returned invalid JSON.');
      const output = outputSchema.safeParse(response.output);
      if (!output.success)
        throw new AgentRuntimeError('invalid_output', 'AI conversation output failed validation.');
      const message = this.input.service.complete(reply, snapshot.hash, output.data.content);
      if (!message)
        throw new AgentRuntimeError('cancelled', 'Conversation input changed while generating.');
      if (input.stream) publish(output.data.content);
      else firstBodyMs = elapsed();
      return message;
    } catch (error) {
      const cancelled = input.signal.aborted || controller.signal.aborted;
      outcome = cancelled
        ? 'cancelled'
        : timeout.aborted
          ? 'timeout'
          : error instanceof AgentRuntimeError
            ? error.category
            : 'failed';
      this.input.service.fail(reply, cancelled ? 'cancelled' : 'failed');
      if (cancelled) throw new AgentRuntimeError('cancelled', 'Reply cancelled.');
      if (timeout.aborted) throw new AgentRuntimeError('timeout', 'Reply timed out.');
      throw error;
    } finally {
      const active = this.#active.get(reply.id);
      if (active?.controller === controller) this.#active.delete(reply.id);
      // 4、诊断只观察结果，写日志失败不能改变已提交的回复或重试状态。
      try {
        this.input.observeTiming?.({
          messageId: reply.id,
          operation: input.request?.operation ?? 'send',
          stream: input.stream,
          modelStartMs,
          firstBodyMs,
          totalMs: elapsed(),
          outcome,
          attempts: [...attempts.values()],
        });
      } catch {
        // 诊断不属于回复提交事务。
      }
    }
  }
}
