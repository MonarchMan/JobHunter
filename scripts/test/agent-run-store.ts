import type {
  AgentRunRecord,
  AgentRunStore,
  ToolCallRecord,
} from '../../packages/common/src/agent/index.js';

/** 供跨模块 Agent 测试核对缓存重用、隐私及工具调用，禁止连接真实存储。 */
export class MemoryAgentRunStore implements AgentRunStore {
  public saveModelRequest(): void {
    /* 请求落库语义由 SQLite 集成测试覆盖。 */
  }
  public restartFailed(cacheKey: string, startedAt: number): AgentRunRecord | null {
    const previous = [...this.runs.values()].find(
      (run) => run.cacheKey === cacheKey && (run.status === 'failed' || run.status === 'cancelled'),
    );
    if (!previous) return null;
    this.runs.set(previous.id, {
      ...previous,
      status: 'running',
      startedAt,
      finishedAt: null,
      output: null,
      outputHash: null,
      errorCategory: null,
      errorSummary: null,
    });
    return previous;
  }
  public nextToolSequence(id: string): number {
    return this.toolCalls.filter((call) => call.agentRunId === id).length;
  }
  /** 测试替身保留失败缓存审计。 */
  public invalidateSucceeded(id: string): void {
    const record = this.required(id);
    this.runs.set(id, { ...record, status: 'failed', errorCategory: 'invalid_output' });
  }
  public readonly runs = new Map<string, AgentRunRecord>();
  public readonly toolCalls: ToolCallRecord[] = [];

  public findSucceeded(cacheKey: string): AgentRunRecord | null {
    return (
      [...this.runs.values()].find(
        (run) => run.cacheKey === cacheKey && run.status === 'succeeded',
      ) ?? null
    );
  }

  public get(id: string): AgentRunRecord | null {
    return this.runs.get(id) ?? null;
  }

  public createRunning(record: AgentRunRecord): void {
    this.runs.set(record.id, record);
  }

  public completeSucceeded(
    input: Parameters<AgentRunStore['completeSucceeded']>[0],
  ): ReturnType<AgentRunStore['completeSucceeded']> {
    const winner = this.findSucceeded(input.cacheKey);
    if (winner) return { kind: 'race', record: winner };
    const current = this.required(input.id);
    const record: AgentRunRecord = {
      ...current,
      status: 'succeeded',
      cacheKey: input.cacheKey,
      output: input.output,
      outputHash: input.outputHash,
      ...input.usage,
      errorCategory: null,
      errorSummary: null,
      finishedAt: input.finishedAt,
    };
    this.runs.set(record.id, record);
    return { kind: 'stored', record };
  }

  public completeFailed(input: Parameters<AgentRunStore['completeFailed']>[0]): AgentRunRecord {
    const current = this.required(input.id);
    const record: AgentRunRecord = {
      ...current,
      status: input.status,
      errorCategory: input.category,
      errorSummary: input.summary,
      ...input.usage,
      finishedAt: input.finishedAt,
    };
    this.runs.set(record.id, record);
    return record;
  }

  public saveToolCall(record: ToolCallRecord): void {
    this.toolCalls.push(record);
  }

  private required(id: string): AgentRunRecord {
    const run = this.runs.get(id);
    if (!run) throw new TypeError('Run not found.');
    return run;
  }
}
