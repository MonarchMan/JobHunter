import {
  AgentRuntimeError,
  type AgentRunner,
  type AgentRunnerResult,
} from '@jobhunter/common/agent';
import type {
  ExternalResearchExecutor,
  ExternalResearchInput,
  ExternalResearchOutput,
} from '@jobhunter/user/ports/index';
import { ExternalResearchExecutorError } from '@jobhunter/user/ports/index';
import { mergeResearchFindings } from '../interview/research-findings.js';
import {
  configuredResearchAgent,
  researchModelContext,
  verifiedResearchFindings,
  type ResearchReview,
} from './configured-research-context.js';
import {
  collectBrowserResearchEvidence,
  type CollectedBrowserResearchEvidence,
} from './research-browser-evidence.js';
import type {
  ResearchBrowserGateway,
  ResearchBrowserGatewayOptions,
} from './research-browser-gateway.js';
import type { CommunityResearchBundle } from '@jobhunter/user/domain';

/** 配置模型研究执行器的可替换依赖，仅用于装配与测试。 */
export interface ConfiguredModelResearchExecutorOptions {
  readonly startBrowserGateway?: (
    options: ResearchBrowserGatewayOptions,
  ) => Promise<ResearchBrowserGateway>;
}

/** 将 Agent 错误映射为外部研究任务的稳定重试分类。 */
function researchError(error: unknown): ExternalResearchExecutorError {
  if (!(error instanceof AgentRuntimeError)) {
    return new ExternalResearchExecutorError('permanent', 'Configured model research failed.');
  }
  if (error.category === 'cancelled') {
    return new ExternalResearchExecutorError(
      'cancelled',
      'Configured model research was cancelled.',
    );
  }
  if (error.category === 'invalid_auth' || error.category === 'configuration') {
    return new ExternalResearchExecutorError(
      'invalid_config',
      'Configured model authentication or settings are unavailable.',
    );
  }
  if (error.category === 'budget_exceeded') {
    return new ExternalResearchExecutorError('permanent', '面经研究已达到模型预算上限。');
  }
  if (error.retryable || error.category === 'rate_limited' || error.category === 'timeout') {
    return new ExternalResearchExecutorError(
      'temporary',
      'Configured model research is temporarily unavailable.',
    );
  }
  return new ExternalResearchExecutorError(
    'permanent',
    'Configured model returned an invalid research result.',
  );
}

/** 由 Worker 采集公开网页，再交给统一配置模型处理。 */
export class ConfiguredModelResearchExecutor implements ExternalResearchExecutor {
  public readonly key = 'configured-model' as const;
  public readonly version = 'v1' as const;
  public readonly capabilitySummary = Object.freeze({
    liveWebSearch: false,
    browserTools: Object.freeze([]),
    sandbox: 'isolated-evidence-model-api' as const,
  });

  readonly #runner: AgentRunner;
  readonly #startBrowserGateway:
    ((options: ResearchBrowserGatewayOptions) => Promise<ResearchBrowserGateway>) | undefined;

  public constructor(runner: AgentRunner, options: ConfiguredModelResearchExecutorOptions = {}) {
    this.#runner = runner;
    this.#startBrowserGateway = options.startBrowserGateway;
  }

  /** 在整次研究的截止时间内先核验首批证据，再按具体缺口最多补搜一次。 */
  public async execute(
    input: ExternalResearchInput,
    signal: AbortSignal,
  ): Promise<ExternalResearchOutput> {
    const timeout = AbortSignal.timeout(input.timeoutMs);
    const bounded = AbortSignal.any([signal, timeout]);
    try {
      // 1、强制核验首轮题目；网页内容与模型建议都不能更改网关的权限。
      bounded.throwIfAborted();
      const evidence = await collectBrowserResearchEvidence(
        input,
        bounded,
        this.#startBrowserGateway,
      );
      const review = await this.#modelStep(input, bounded, 'experience-research', evidence, null);
      bounded.throwIfAborted();
      const { maxSources, maxQuestionsPerSource } = input.brief;
      let findings = mergeResearchFindings(
        [verifiedResearchFindings(review, evidence, input.requestFingerprint)],
        maxSources,
        maxQuestionsPerSource,
      );
      let lastRun = review.run;
      let cacheHit = review.cacheHit;
      // 2、仅有新页面才再次提取；首轮可核验成果不依赖模型第二次复述。
      if (
        review.output.followUp &&
        evidence.canSupplement &&
        (findings?.sources.length ?? 0) < maxSources
      ) {
        const supplement = await collectBrowserResearchEvidence(
          input,
          bounded,
          this.#startBrowserGateway,
          {
            previous: evidence,
            query: review.output.followUp.query,
          },
        );
        bounded.throwIfAborted();
        if (supplement.pages.length) {
          try {
            const final = await this.#modelStep(
              input,
              bounded,
              'experience-research-finalize',
              supplement,
              findings,
            );
            findings = mergeResearchFindings(
              [findings, verifiedResearchFindings(final, supplement, input.requestFingerprint)],
              maxSources,
              maxQuestionsPerSource,
            );
            lastRun = final.run;
            cacheHit = cacheHit && final.cacheHit;
          } catch (error) {
            // 2.a、可选提取达到预算时仍交付已核验结果；取消、网络与契约错误沿原路径上报。
            if (
              !findings ||
              !(error instanceof AgentRuntimeError) ||
              error.category !== 'budget_exceeded'
            )
              throw error;
            cacheHit = false;
          }
        }
      }
      bounded.throwIfAborted();
      // 3、只向任务交付非空、有界的结果，随后按原有入口完成导入校验。
      if (!findings)
        throw new ExternalResearchExecutorError(
          'permanent',
          'Browser research result has no interview questions backed by this browser trace.',
        );
      // 抓取可能晚于已恢复的模型步骤，交付包记录本次组装完成的时刻。
      const bundleText = JSON.stringify({ ...findings, generatedAt: new Date().toISOString() });
      if (Buffer.byteLength(bundleText, 'utf8') > input.maximumOutputBytes) {
        throw new ExternalResearchExecutorError(
          'permanent',
          'Configured model research result exceeded the configured size limit.',
        );
      }
      return {
        bundleText,
        externalSessionId: lastRun.id,
        diagnosticSummary: cacheHit ? 'Configured model research reused a verified run.' : null,
      };
    } catch (error) {
      if (signal.aborted)
        throw new ExternalResearchExecutorError(
          'cancelled',
          'Configured model research was cancelled.',
        );
      if (timeout.aborted)
        throw new ExternalResearchExecutorError(
          'temporary',
          'Configured model research timed out.',
        );
      if (error instanceof ExternalResearchExecutorError) throw error;
      throw researchError(error);
    }
  }

  /** 后台研究分阶段复用同任务、同证据的模型结果，即时调用独立执行。 */
  #modelStep(
    input: ExternalResearchInput,
    signal: AbortSignal,
    stepKey: string,
    evidence: CollectedBrowserResearchEvidence,
    accepted: CommunityResearchBundle | null,
  ): Promise<AgentRunnerResult<ResearchReview>> {
    signal.throwIfAborted();
    const request = {
      definition: configuredResearchAgent,
      value: researchModelContext(input.brief, evidence, accepted),
      signal,
    };
    return input.taskId
      ? this.#runner.runStep({
          ...request,
          execution: { taskId: input.taskId, stepKey, resourceKey: input.requestId },
        })
      : this.#runner.run(request);
  }
}
