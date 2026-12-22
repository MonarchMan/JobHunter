import type { ModelClient } from '@jobhunter/common/agent';
import { setTimeout as delay } from 'node:timers/promises';

/** 浏览器夹具的确定性模型；只覆盖直接会话链路，不访问网络或创建 Agent 运行。 */
export function createBrowserTestAiModel(): ModelClient {
  return {
    metadata: {
      provider: 'browser-fixture',
      model: 'browser-fixture-model',
      config: {},
      costCurrency: 'USD' as const,
      pricingVersion: 'fixture',
    },
    async complete(request, signal) {
      request.onText?.('{"content":"测试流式');
      await delay(1_000, undefined, { signal });
      request.onText?.('回复"}');
      return {
        kind: 'output',
        output: { content: '测试流式回复' },
        usage: { inputTokens: 0, outputTokens: 0, estimatedCostMicros: 0 },
      };
    },
  };
}
