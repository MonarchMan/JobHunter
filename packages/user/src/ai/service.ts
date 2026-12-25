import { z } from 'zod';
import { contentHash, parseId, type Clock, type IdGenerator } from '@jobhunter/common/domain';
import type { CandidateProfileRepository } from '../ports/profiles.js';
import type { AiProject, AiMessage, AiSession, AiSessionRepository } from '../ports/ai-sessions.js';

/** 提示词仅在创建时可选，后续更新严格限制可变字段。 */
const titleSchema = z.string().trim().min(1).max(160);
export const createAiSessionSchema = z
  .object({
    promptId: z.uuid(),
    title: titleSchema,
    projectId: z.string().min(1).nullable().optional(),
  })
  .strict();
const sessionChange = z
  .object({
    id: z.string().min(1),
    title: titleSchema.optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    projectId: z.string().min(1).nullable().optional(),
  })
  .strict();
const projectChange = z.union([
  z.object({ deleteId: z.string().min(1) }).strict(),
  z
    .object({
      id: z.string().min(1).optional(),
      name: titleSchema,
      roots: z
        .array(
          z
            .string()
            .trim()
            .min(1)
            .max(4096)
            .regex(/^(?:\/|[a-z]:[\\/]|\\\\)/iu),
        )
        .max(32),
    })
    .strict(),
]);
export const aiMessageTextSchema = z.string().trim().min(1).max(20_000);
/** 请求与崩溃恢复共用超时，读取历史时无需依赖进程内执行表。 */
export const aiReplyTimeoutMs = 90_000;
// 首屏和侧栏重读使用同一套校验规则，避免为每次列表请求重新构造校验器。
const listQuery = z.string().trim().max(200);
const listOffset = z.number().int().nonnegative();

/** 超时只改变读取结果，数据库中的占位在下次写入时回收。 */
function visibleMessage(message: AiMessage, now: number): AiMessage {
  return message.status === 'pending' && now - message.updatedAt >= aiReplyTimeoutMs
    ? { ...message, status: 'failed' }
    : message;
}

/** 并发发送或重试必须先刷新会话。 */
export class AiReplyConflictError extends Error {}

/** 已提交的生成占位和尾部增量；前一会话版本不符时，浏览器必须重新读取。 */
export interface AiReplyReceipt {
  readonly previousUpdatedAt: number | null;
  readonly session: AiSession;
  readonly messages: readonly AiMessage[];
}

/** 编排会话和当前画像关联；不保存回答修订或派生知识。 */
export class AiSessionService {
  public constructor(
    private readonly input: {
      repository: AiSessionRepository;
      profiles: CandidateProfileRepository;
      clock: Clock;
      ids: IdGenerator;
    },
  ) {}
  /** 列表与正文分离，按需检索。 */
  public list(query = '', archived = false, offset = 0): readonly AiSession[] {
    return this.input.repository.list(listQuery.parse(query), archived, listOffset.parse(offset));
  }
  /** 工作区可包含独立项目和简历项目。 */
  public projects(): AiProject[] {
    return this.input.repository.projects();
  }
  /** 维护项目，不打开或扫描用户的目录。 */
  public changeProject(input: unknown): void {
    const change = projectChange.parse(input);
    this.input.repository.transaction(() => {
      if ('deleteId' in change) {
        this.input.repository.deleteProject(change.deleteId);
        return;
      }
      const previous = change.id ? this.project(change.id) : null;
      this.input.repository.saveProject(
        {
          profileId: null,
          profileProjectId: null,
          ...previous,
          id: change.id ?? this.input.ids.generate(),
          name: change.name,
          roots: [...new Set(change.roots)],
        },
        this.input.clock.now(),
      );
    });
  }
  /** 禁止写入悬空关联。 */
  private project(id: string): AiProject {
    const project = this.projects().find((item) => item.id === id);
    if (!project) throw new TypeError('Project not found.');
    return project;
  }
  /** 仅合并本次操作指定的字段。 */
  public update(input: unknown): AiSession {
    const patch = sessionChange.parse(input);
    return this.input.repository.transaction(() => {
      const current = this.input.repository.get(patch.id);
      if (!current) throw new TypeError('Session not found.');
      if (patch.projectId) this.project(patch.projectId);
      const now = this.input.clock.now();
      const updated = {
        ...current,
        title: patch.title ?? current.title,
        projectId: patch.projectId === undefined ? current.projectId : patch.projectId,
        pinnedAt: patch.pinned === undefined ? current.pinnedAt : patch.pinned ? now : null,
        archivedAt: patch.archived === undefined ? current.archivedAt : patch.archived ? now : null,
        updatedAt: Math.max(now, current.updatedAt + 1),
      };
      this.input.repository.update(updated);
      return updated;
    });
  }
  /** 汇总当前消息和可选关联，读取不会触发模型调用。 */
  public detail(
    id: string,
    before?: number,
  ): {
    session: AiSession;
    messages: readonly AiMessage[];
  } {
    const session = this.input.repository.get(id);
    if (!session) throw new TypeError('AI session not found.');
    const now = this.input.clock.now();
    return {
      session,
      messages: this.input.repository
        .messages(id, before)
        .map((message) => visibleMessage(message, now)),
    };
  }
  /** 每次发送在同一事务内追加用户消息和唯一的助手占位，只有末条可能仍在生成。 */
  private latestMessage(id: string): AiMessage | undefined {
    const { repository, clock } = this.input;
    if (!repository.get(id)) throw new TypeError('AI session not found.');
    const [last] = repository.messages(id, Number.MAX_SAFE_INTEGER, 1);
    return last && visibleMessage(last, clock.now());
  }
  /** 首发只写一次。即使客户端断线重发，同一标识也无法重复创建或追加消息。 */
  public start(
    id: string,
    value: z.infer<typeof createAiSessionSchema>,
    text: string,
    checkPrompt: (id: string) => void,
  ): AiMessage {
    z.uuid().parse(id);
    return this.input.repository.transaction(() => {
      if (this.input.repository.get(id)) throw new AiReplyConflictError();
      checkPrompt(value.promptId);
      this.create(value, id);
      return this.send(id, text);
    });
  }

  /** 在同一事务取得生成前的会话版本和提交后的尾部，供流式客户端无阻塞接收。 */
  public prepareReply(
    sessionId: string,
    createReply: () => AiMessage,
  ): { reply: AiMessage; receipt: AiReplyReceipt } {
    const { repository } = this.input;
    return repository.transaction(() => {
      const previousUpdatedAt = repository.get(sessionId)?.updatedAt ?? null;
      const reply = createReply();
      const session = repository.get(sessionId);
      if (session?.id !== reply.sessionId) throw new AiReplyConflictError();
      // 发送最多会新增用户和助手消息，并取消上一条失败的助手回复。
      const messages = repository.messages(sessionId, Number.MAX_SAFE_INTEGER, 3);
      return { reply, receipt: { previousUpdatedAt, session, messages } };
    });
  }
  /** 只接受已存在的项目，角色由入口检查本地文件。 */
  public create(
    value: z.infer<typeof createAiSessionSchema>,
    id: string = this.input.ids.generate(),
  ): AiSession {
    const parsed = createAiSessionSchema.parse(value);
    return this.input.repository.transaction(() => {
      if (parsed.projectId) this.project(parsed.projectId);
      const now = this.input.clock.now();
      const session = {
        id,
        title: parsed.title,
        promptId: parsed.promptId,
        projectId: parsed.projectId ?? null,
        pinnedAt: null,
        archivedAt: null,
        lastMessageAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.input.repository.create(session);
      return session;
    });
  }
  /** 原子保存用户输入及助手占位消息，实际模型调用由当前 Web 请求执行。 */
  public send(sessionId: string, text: string): AiMessage {
    const content = aiMessageTextSchema.parse(text);
    return this.input.repository.transaction(() => {
      const previous = this.latestMessage(sessionId);
      if (previous?.status === 'pending') throw new AiReplyConflictError();
      const now = this.input.clock.now();
      // 新一轮对话取代尚未成功的旧回复，避免迟到内容混入新的输入。
      if (previous?.status === 'failed')
        this.input.repository.transition(previous, 'cancelled', '', now);
      const sequence = (previous?.sequence ?? 0) + 1;
      this.input.repository.insert({
        id: this.input.ids.generate(),
        sessionId,
        role: 'user',
        content,
        sequence,
        status: 'completed',
        createdAt: now,
        updatedAt: now,
      });
      const reply: AiMessage = {
        id: this.input.ids.generate(),
        sessionId,
        role: 'assistant',
        content: '',
        sequence: sequence + 1,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      this.input.repository.insert(reply);
      return reply;
    });
  }
  /** 重用末条未成功的助手消息，避免重复追加用户回答；同一版本只能重试一次。 */
  public retry(sessionId: string, messageId: string, expectedUpdatedAt: number): AiMessage {
    return this.input.repository.transaction(() => {
      const message = this.latestMessage(sessionId);
      if (
        message?.role !== 'assistant' ||
        message.id !== messageId ||
        message.updatedAt !== expectedUpdatedAt ||
        (message.status !== 'failed' && message.status !== 'cancelled')
      )
        throw new AiReplyConflictError();
      const updatedAt = Math.max(this.input.clock.now(), message.updatedAt + 1);
      if (!this.input.repository.transition(message, 'pending', '', updatedAt))
        throw new AiReplyConflictError();
      return { ...message, status: 'pending', content: '', updatedAt };
    });
  }
  /** 仅允许覆盖用户消息；时间戳冲突拒绝保存，关联执行立即撤销。 */
  public edit(
    sessionId: string,
    messageId: string,
    content: string,
    expectedUpdatedAt: number,
  ): AiMessage {
    return this.input.repository.transaction(() => {
      const message = this.input.repository.message(sessionId, messageId);
      if (message?.role !== 'user') throw new TypeError('User message not found.');
      const updatedAt = Math.max(message.updatedAt + 1, this.input.clock.now());
      const normalized = aiMessageTextSchema.parse(content);
      if (!this.input.repository.edit(messageId, normalized, expectedUpdatedAt, updatedAt))
        throw new TypeError('Message changed; reload before editing.');
      return { ...message, content: normalized, updatedAt };
    });
  }
  /** 删除会话，模型账本保持独立。 */
  public delete(id: string): void {
    this.input.repository.transaction(() => {
      this.input.repository.delete(id);
    });
  }
  /** 每次调用只读取当前事实和当前消息；项目删除后退化为无项目对话。 */
  public context(
    sessionId: string,
    messageId: string,
  ): {
    promptId: string;
    value: {
      project: unknown;
      messages: { role: AiMessage['role']; content: string }[];
    };
    hash: string;
  } {
    const detail = this.detail(sessionId);
    const target = detail.messages.find(
      (message) => message.id === messageId && message.role === 'assistant',
    );
    if (target?.status !== 'pending') throw new AiReplyConflictError();
    const linked = detail.session.projectId ? this.project(detail.session.projectId) : null;
    const profileId = linked?.profileId;
    const current = profileId
      ? this.input.profiles.getCurrentVersion(parseId(profileId, 'CandidateProfile'))
      : null;
    const project = current?.effective.projects.find(
      (item) => item.id === linked?.profileProjectId,
    );
    const value = {
      project: project
        ? {
            name: project.name,
            role: project.role,
            highlights: project.highlights,
            startDate: project.startDate,
            endDate: project.endDate,
          }
        : null,
      messages: detail.messages
        .filter((message) => message.sequence < target.sequence && message.status === 'completed')
        .map(({ role, content }) => ({ role, content })),
    };
    return {
      promptId: detail.session.promptId,
      value,
      hash: contentHash({
        value,
        projectId: detail.session.projectId,
        generation: target.updatedAt,
      }),
    };
  }
  /** 在短事务内复核并返回已提交消息，防止迟到结果覆盖修改后的输入。 */
  public complete(reply: AiMessage, hash: string, content: string): AiMessage | null {
    return this.input.repository.transaction(() => {
      const target = this.latestMessage(reply.sessionId);
      if (
        target?.id !== reply.id ||
        target.updatedAt !== reply.updatedAt ||
        target.status !== 'pending'
      )
        return null;
      if (this.context(reply.sessionId, reply.id).hash !== hash) {
        this.input.repository.transition(reply, 'cancelled', '', this.input.clock.now());
        return null;
      }
      const updatedAt = Math.max(reply.updatedAt + 1, this.input.clock.now());
      if (!this.input.repository.transition(reply, 'completed', content, updatedAt)) return null;
      return { ...reply, status: 'completed', content, updatedAt };
    });
  }
  /** 失败只更新回复状态，不把异常或输入正文写入消息。 */
  public fail(reply: AiMessage, status: 'failed' | 'cancelled' = 'failed'): void {
    this.input.repository.transition(reply, status, '', this.input.clock.now());
  }
}
