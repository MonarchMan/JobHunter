import type { ResearchDelivery } from '../ports/research-delivery.js';
import {
  contentHash,
  parseId,
  utcInstant,
  type Clock,
  type IdGenerator,
  type TaskId,
} from '@jobhunter/common/domain';
import {
  communityQuestionFingerprint,
  communityResearchSchemaVersion,
  experienceResearchBriefSchema,
  researchRequestFingerprint,
  type ExperienceResearchBrief,
} from '@jobhunter/user/domain';
import type { ArtifactStore } from '../ports/artifact-store.js';
import type { ExternalResearchExecutorKey } from '../ports/external-research.js';
import {
  InterviewTaskPublicationConflictError,
  type InterviewTaskPublisher,
} from '../ports/interview-task-publisher.js';
import type {
  CommunityExperienceFilter,
  CommunityInterviewExperienceRecord,
  CommunityInterviewQuestionRecord,
  ExperienceResearchDetail,
  ExperienceResearchRequestSummary,
  InterviewResearchRepository,
} from '../ports/interview-research.js';
import type { EnqueueTaskResult, TaskRecord, TaskService } from '@jobhunter/common/tasks';
import { communityResearchJsonSchema, renderCommunityResearchPrompt } from './research-prompt.js';
import { readPromptMarkdown, renderPromptMarkdown } from '@jobhunter/common/agent';
import { normalizeCommunityResearchBundle } from './research-normalization.js';

const deliveryTemplate = readPromptMarkdown(import.meta.url, 'research-delivery.md');
const maximumBundleBytes = 2 * 1024 * 1024;
const maximumPromptBytes = 512 * 1024;
const maximumSchemaBytes = 512 * 1024;

/** 校验审核后面经列表的筛选条件，避免宽泛或空值查询。 */
function normalizeAcceptedFilter(filter: CommunityExperienceFilter): CommunityExperienceFilter {
  const normalized: { company?: string; role?: string; stage?: string } = {};
  for (const key of ['company', 'role', 'stage'] as const) {
    const value = filter[key];
    if (value === undefined) continue;
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > 200) {
      throw new TypeError(`Community experience ${key} filter is invalid.`);
    }
    normalized[key] = trimmed;
  }
  return normalized;
}
const bundleImportLeaseMilliseconds = 5 * 60 * 1_000;

/** 生成同一研究请求下 Prompt/Schema 的稳定逻辑文件 ID。 */
function researchFileId(kind: 'prompt' | 'schema', fingerprint: string): string {
  return contentHash({ fingerprint, kind, scope: 'experience-research-file' });
}

/** 生成研究结果包的稳定逻辑文件 ID。 */
function bundleFileId(requestId: string): string {
  return contentHash({ kind: 'bundle', requestId, scope: 'experience-research-file' });
}

/** 生成导入期间使用的临时结果文件 ID。 */
function stagingBundleFileId(requestId: string, claimToken: string): string {
  return contentHash({ claimToken, kind: 'bundle-staging', requestId });
}

/** 研究请求不存在。 */
export class ExperienceResearchNotFoundError extends Error {
  public constructor() {
    super('Experience research request does not exist.');
    this.name = 'ExperienceResearchNotFoundError';
  }
}

/** 研究请求版本已变化，拒绝旧任务写入。 */
export class ExperienceResearchConflictError extends Error {
  public constructor(message = 'Experience research request changed.') {
    super(message);
    this.name = 'ExperienceResearchConflictError';
  }
}

/** 外部研究包无法解析或不满足证据约束。 */
export class ExperienceResearchBundleError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ExperienceResearchBundleError';
  }
}

/** 研究 Prompt、Schema 或结果文件存储失败。 */
export class ExperienceResearchArtifactError extends Error {
  public constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ExperienceResearchArtifactError';
  }
}

/** 编排网友面经研究请求、外部执行、结果导入和审核。 */
export class ExperienceResearchService {
  readonly #delivery: ResearchDelivery | null;
  readonly #repository: InterviewResearchRepository;
  readonly #artifacts: ArtifactStore;
  readonly #tasks: TaskService | null;
  readonly #taskPublisher: InterviewTaskPublisher | null;
  readonly #clock: Clock;
  readonly #ids: IdGenerator;

  /** 执行应用组件对外暴露的操作。 */
  public constructor(input: {
    readonly delivery?: ResearchDelivery;
    readonly repository: InterviewResearchRepository;
    readonly artifacts: ArtifactStore;
    readonly clock: Clock;
    readonly ids: IdGenerator;
    readonly tasks?: TaskService;
    readonly taskPublisher?: InterviewTaskPublisher;
  }) {
    this.#delivery = input.delivery ?? null;
    this.#repository = input.repository;
    this.#artifacts = input.artifacts;
    this.#tasks = input.tasks ?? null;
    this.#taskPublisher = input.taskPublisher ?? null;
    this.#clock = input.clock;
    this.#ids = input.ids;
  }

  /** 列出研究请求摘要。 */
  public listRequests(): readonly ExperienceResearchRequestSummary[] {
    return this.#repository.listRequests().map((request) => {
      const task = request.currentTaskId ? this.#tasks?.get(request.currentTaskId) : null;
      return {
        request,
        currentTask: task
          ? { id: task.id, status: task.status, errorCategory: task.errorCategory }
          : null,
      };
    });
  }

  /** 列出已审核通过、可进入历史面经的网友面经。 */
  public listAccepted(
    filter: CommunityExperienceFilter = {},
  ): ReturnType<InterviewResearchRepository['listAccepted']> {
    return this.#repository.listAccepted(normalizeAcceptedFilter(filter));
  }

  /** 获取研究请求及其当前候选结果。 */
  public get(requestIdValue: string): ExperienceResearchDetail {
    const detail = this.#repository.getRequest(
      parseId(requestIdValue, 'ExperienceResearchRequest'),
    );
    if (!detail) throw new ExperienceResearchNotFoundError();
    return {
      ...detail,
      ...(this.#delivery ? { outputPath: this.#delivery.location(detail.request.id) } : {}),
    };
  }

  /** 创建冻结研究简报，并持久化对应 Prompt 与输出 Schema。 */
  public async create(briefValue: ExperienceResearchBrief): Promise<{
    // 1、校验简报并计算指纹；2、保存 Prompt/Schema 文件；3、创建 ready 请求记录。
    readonly detail: ExperienceResearchDetail;
    readonly deduplicated: boolean;
  }> {
    const brief = experienceResearchBriefSchema.parse(briefValue);
    const promptHash = contentHash(renderCommunityResearchPrompt(brief, 'content-identity'));
    const baseFingerprint = contentHash({ brief: researchRequestFingerprint(brief), promptHash });
    const related = this.#repository
      .listRequests()
      .filter(
        (request) =>
          request.promptHash === promptHash &&
          researchRequestFingerprint(request.brief) === researchRequestFingerprint(brief),
      );
    for (const request of related) {
      if ((request.bundleFileVersionNo ?? 0) >= 5) continue;
      const detail = this.#repository.getRequest(request.id);
      if (!detail) continue;
      const accepted = detail.experiences.some(
        (experience) => experience.reviewStatus === 'accepted',
      );
      if (!accepted) {
        await this.#delivery?.prepare(request.id);
        return { detail: this.get(request.id), deduplicated: true };
      }
    }
    const generation = related.length + 1;
    const fingerprint =
      generation === 1
        ? baseFingerprint
        : contentHash({ baseFingerprint, generation, kind: 'experience-research-request' });
    const concurrent = this.#repository.findByFingerprint(fingerprint);
    if (concurrent) {
      await this.#delivery?.prepare(concurrent.request.id);
      return { detail: this.get(concurrent.request.id), deduplicated: true };
    }
    const now = this.#clock.now();
    const requestId = parseId(this.#ids.generate(), 'ExperienceResearchRequest');
    const prompt = renderCommunityResearchPrompt(brief, fingerprint);
    const schema = communityResearchJsonSchema();
    const promptFileId = researchFileId('prompt', fingerprint);
    const schemaFileId = researchFileId('schema', fingerprint);
    const promptFile = await this.#artifacts.put({
      id: promptFileId,
      kind: 'interview_research',
      name: `${requestId}-prompt.md`,
      mediaType: 'text/markdown; charset=utf-8',
      content: new TextEncoder().encode(prompt),
      createdAt: now,
      logicalFile: 'new',
    });
    const schemaFile = await this.#artifacts.put({
      id: schemaFileId,
      kind: 'interview_research',
      name: `${requestId}-schema.json`,
      mediaType: 'application/schema+json',
      content: new TextEncoder().encode(JSON.stringify(schema, null, 2)),
      createdAt: now,
      logicalFile: 'new',
    });
    const detail = this.#repository.createRequest({
      id: requestId,
      brief,
      requestFingerprint: fingerprint,
      promptHash,
      schemaVersion: communityResearchSchemaVersion,
      promptFileId: promptFile.id,
      promptFileVersionNo: promptFile.versionNo,
      schemaFileId: schemaFile.id,
      schemaFileVersionNo: schemaFile.versionNo,
      bundleFileId: null,
      bundleFileVersionNo: null,
      currentTaskId: null,
      state: 'ready',
      revision: 0,
      createdAt: now,
      updatedAt: now,
    });
    await this.#delivery?.prepare(detail.request.id);
    return { detail: this.get(detail.request.id), deduplicated: detail.request.id !== requestId };
  }

  /** 读取指定请求的冻结 Prompt 文本。 */
  public async prompt(
    requestIdValue: string,
    signal?: AbortSignal,
    includeDelivery = true,
  ): Promise<string> {
    const detail = this.get(requestIdValue);
    let bytes: Uint8Array;
    try {
      bytes = (
        await this.#artifacts.read({
          id: detail.request.promptFileId,
          versionNo: detail.request.promptFileVersionNo,
          kind: 'interview_research',
          maximumBytes: maximumPromptBytes,
          ...(signal ? { signal } : {}),
        })
      ).content;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new ExperienceResearchArtifactError('Frozen research prompt is unavailable.', {
        cause: error,
      });
    }
    try {
      const prompt = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!prompt.trim()) throw new TypeError('Frozen research prompt is empty.');
      if (!this.#delivery || !includeDelivery) return prompt;
      await this.#delivery.prepare(detail.request.id);
      const delivery = renderPromptMarkdown(deliveryTemplate, {
        location: this.#delivery.location(detail.request.id),
      });
      return `${prompt}\n\n${delivery}`;
    } catch (error) {
      throw new ExperienceResearchArtifactError('Frozen research prompt is invalid.', {
        cause: error,
      });
    }
  }

  /** 读取指定请求的冻结输出 Schema。 */
  public async schema(
    requestIdValue: string,
    signal?: AbortSignal,
  ): Promise<Readonly<Record<string, unknown>>> {
    const detail = this.get(requestIdValue);
    let bytes: Uint8Array;
    try {
      bytes = (
        await this.#artifacts.read({
          id: detail.request.schemaFileId,
          versionNo: detail.request.schemaFileVersionNo,
          kind: 'interview_research',
          maximumBytes: maximumSchemaBytes,
          ...(signal ? { signal } : {}),
        })
      ).content;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new ExperienceResearchArtifactError('Frozen research schema is unavailable.', {
        cause: error,
      });
    }
    try {
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('Frozen research schema must be a JSON object.');
      }
      return value as Readonly<Record<string, unknown>>;
    } catch (error) {
      throw new ExperienceResearchArtifactError('Frozen research schema is invalid.', {
        cause: error,
      });
    }
  }

  /** 将 ready 研究请求投递给外部研究执行器。 */
  public enqueueExecution(input: {
    // 1、校验请求状态和执行器；2、写入任务并绑定请求版本；3、返回去重后的任务。
    readonly requestId: string;
    readonly executorKey: ExternalResearchExecutorKey;
    readonly idempotencyToken: string;
  }): { readonly task: TaskRecord; readonly deduplicated: boolean } {
    if (!this.#tasks || !this.#taskPublisher) {
      throw new TypeError('Research execution task service is unavailable.');
    }
    const detail = this.get(input.requestId);
    const allCandidatesRejected =
      detail.experiences.length > 0 &&
      detail.experiences.every((experience) => experience.reviewStatus === 'rejected');
    const canReplaceRejectedBundle =
      detail.request.state === 'completed' &&
      allCandidatesRejected &&
      (detail.request.bundleFileVersionNo ?? 0) < 5;
    if (detail.request.state !== 'ready' && !canReplaceRejectedBundle) {
      throw new ExperienceResearchConflictError('Research request is not ready for execution.');
    }
    const token = input.idempotencyToken.trim();
    if (token.length < 8 || token.length > 200)
      throw new TypeError('Idempotency token is invalid.');
    let result: EnqueueTaskResult;
    try {
      result = this.#taskPublisher.publishExperienceResearch({
        command: {
          taskType: 'interview.experience-research.execute',
          payload: {
            requestId: detail.request.id,
            requestFingerprint: detail.request.requestFingerprint,
            expectedRevision: detail.request.revision,
            executorKey: input.executorKey,
          },
          idempotencyKey: `interview.research:${detail.request.id}:${input.executorKey}:${token}`,
        },
        requestId: detail.request.id,
        expectedRevision: detail.request.revision,
        now: this.#clock.now(),
      });
    } catch (error) {
      if (error instanceof InterviewTaskPublicationConflictError) {
        throw new ExperienceResearchConflictError('另一个研究任务仍在收尾，请稍后重试。');
      }
      throw error;
    }
    return { task: result.task, deduplicated: result.kind !== 'enqueued' };
  }

  /** 将系统执行结果写到与外部 Agent 相同的交付位置。 */
  public async deliverResult(requestId: string, content: Uint8Array): Promise<void> {
    this.get(requestId);
    if (!this.#delivery) throw new TypeError('Research delivery is unavailable.');
    await this.#delivery.write(requestId, content);
  }

  /** 检查指定位置；相同内容重复检查保留原候选 ID 和审核结果。 */
  public async checkResult(input: {
    readonly requestId: string;
    readonly expectedRevision: number;
    readonly taskId?: TaskId;
    readonly signal?: AbortSignal;
  }): Promise<ExperienceResearchDetail> {
    if (!this.#delivery) throw new TypeError('Research delivery is unavailable.');
    input.signal?.throwIfAborted();
    const current = this.get(input.requestId);
    let bytes: Uint8Array;
    try {
      bytes = await this.#delivery.read(input.requestId);
    } catch (error) {
      throw new ExperienceResearchBundleError(
        error instanceof Error ? error.message : '无法读取研究结果文件。',
      );
    }
    if (current.request.bundleFileId && current.request.bundleFileVersionNo) {
      const previous = await this.#artifacts.read({
        id: current.request.bundleFileId,
        versionNo: current.request.bundleFileVersionNo,
        kind: 'interview_research',
        maximumBytes: maximumBundleBytes,
      });
      if (
        previous.content.length === bytes.length &&
        previous.content.every((value, index) => value === bytes[index])
      )
        return current;
    }
    await this.importBundle({ ...input, bytes });
    return this.get(input.requestId);
  }

  /** 导入外部研究 JSON 包，校验来源、问题去重与版本后保存候选。 */
  public async importBundle(input: {
    // 1、读取并限制结果文件；2、规范化研究包；3、写入候选与来源；4、推进请求 revision。
    readonly requestId: string;
    readonly expectedRevision: number;
    readonly bytes: Uint8Array;
    readonly taskId?: TaskId;
    readonly signal?: AbortSignal;
  }): Promise<ExperienceResearchDetail> {
    input.signal?.throwIfAborted();
    if (input.bytes.byteLength === 0 || input.bytes.byteLength > maximumBundleBytes) {
      throw new ExperienceResearchBundleError('研究包必须非空且不超过 2 MiB。');
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(input.bytes);
    } catch {
      throw new ExperienceResearchBundleError('研究包必须使用 UTF-8 编码。');
    }
    let value: unknown;
    try {
      value = JSON.parse(text) as unknown;
    } catch {
      throw new ExperienceResearchBundleError('研究包不是有效 JSON。');
    }
    const requestId = parseId(input.requestId, 'ExperienceResearchRequest');
    const taskId = input.taskId === undefined ? undefined : parseId(input.taskId, 'Task');
    const current = this.#repository.getRequest(requestId);
    if (!current) throw new ExperienceResearchNotFoundError();
    if (current.request.schemaVersion !== communityResearchSchemaVersion) {
      throw new ExperienceResearchBundleError('当前版本不支持该研究请求的 Bundle Schema。');
    }
    if (current.request.revision !== input.expectedRevision) {
      throw new ExperienceResearchConflictError();
    }
    if ((current.request.bundleFileVersionNo ?? 0) >= 5) {
      throw new ExperienceResearchConflictError('该研究请求已保留 5 个有效 Bundle 版本。');
    }
    let bundle;
    try {
      bundle = normalizeCommunityResearchBundle({
        value,
        brief: current.request.brief,
        expectedFingerprint: current.request.requestFingerprint,
      });
    } catch (error) {
      throw new ExperienceResearchBundleError(
        error instanceof Error ? error.message : '研究包校验失败。',
      );
    }
    const canonicalBundleFileId = current.request.bundleFileId ?? bundleFileId(requestId);
    const sources = new Map(bundle.sources.map((source) => [source.url, source]));
    const experiences: CommunityInterviewExperienceRecord[] = [];
    const questions: CommunityInterviewQuestionRecord[] = [];
    bundle.experiences.forEach((candidate, experienceIndex) => {
      const source = sources.get(candidate.sourceUrl);
      if (!source) throw new ExperienceResearchBundleError('研究来源在规范化后缺失。');
      const experienceId = parseId(this.#ids.generate(), 'InterviewExperience');
      const topics = [...new Set(candidate.questions.flatMap((question) => question.topics))];
      experiences.push({
        id: experienceId,
        fileId: canonicalBundleFileId,
        sequenceNo: experienceIndex + 1,
        researchRequestId: requestId,
        reviewStatus: 'needs_review',
        company: candidate.company,
        role: candidate.role,
        stage: candidate.stage,
        occurredOn: candidate.occurredAt?.slice(0, 10) ?? null,
        tags: topics,
        notes: null,
        sourceUrl: candidate.sourceUrl,
        sourceTitle: source.title,
        sourcePublishedAt: source.publishedAt,
        sourceRetrievedAt: source.retrievedAt,
        verificationStatus: 'unverified',
      });
      candidate.questions.forEach((question, questionIndex) => {
        questions.push({
          id: parseId(this.#ids.generate(), 'InterviewQuestionEntry'),
          experienceId,
          sequenceNo: questionIndex + 1,
          question: question.text,
          answerExcerpt: question.answerExcerpt,
          topics: question.topics,
          questionFingerprint: communityQuestionFingerprint(question.text),
        });
      });
    });
    const claimToken = this.#ids.generate();
    const stagingFileId = stagingBundleFileId(requestId, claimToken);
    const now = this.#clock.now();
    input.signal?.throwIfAborted();
    if (
      !this.#repository.claimBundleImport({
        requestId,
        expectedRevision: input.expectedRevision,
        ...(taskId === undefined ? {} : { taskId }),
        claimToken,
        stagingFileId,
        now,
        staleBefore: utcInstant(Math.max(0, now - bundleImportLeaseMilliseconds)),
      })
    ) {
      throw new ExperienceResearchConflictError();
    }

    let completed = false;
    try {
      input.signal?.throwIfAborted();
      const staged = await this.#artifacts.put({
        id: stagingFileId,
        kind: 'interview_research',
        name: `${requestId}-bundle-pending.json`,
        mediaType: 'application/json',
        content: input.bytes,
        createdAt: now,
        logicalFile: 'new',
      });
      input.signal?.throwIfAborted();
      const replaced = this.#repository.replaceCandidates({
        requestId,
        expectedRevision: input.expectedRevision,
        ...(taskId === undefined ? {} : { taskId }),
        claimToken,
        bundleFileId: canonicalBundleFileId,
        stagingFileId: staged.id,
        stagingFileVersionNo: staged.versionNo,
        stagingEntityId: staged.entityId,
        experiences,
        questions,
        warnings: bundle.warnings,
        now,
      });
      if (!replaced) throw new ExperienceResearchConflictError();
      completed = true;
      return replaced;
    } finally {
      if (!completed) {
        this.#repository.abandonBundleImport({ requestId, claimToken, stagingFileId });
      }
    }
  }

  /** 审核候选面经，接受后才会出现在网友面经历史中。 */
  public review(input: {
    readonly requestId: string;
    readonly experienceId: string;
    readonly expectedRevision: number;
    readonly decision: 'accept' | 'reject';
  }): ExperienceResearchDetail {
    const result = this.#repository.reviewCandidate({
      requestId: parseId(input.requestId, 'ExperienceResearchRequest'),
      experienceId: parseId(input.experienceId, 'InterviewExperience'),
      expectedRevision: input.expectedRevision,
      decision: input.decision,
      now: this.#clock.now(),
    });
    if (!result) throw new ExperienceResearchConflictError();
    return result;
  }
}
