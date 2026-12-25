/** 通用 AI 对话记录；会话没有终止状态，消息独立记录生成结果。 */
export interface AiSession {
  readonly id: string;
  readonly promptId: string;
  readonly projectId: string | null;
  readonly pinnedAt: number | null;
  readonly archivedAt: number | null;
  readonly lastMessageAt: number | null;
  readonly title: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** 消息只保存当前内容；用户编辑通过时间戳进行并发校验。 */
export interface AiMessage {
  readonly id: string;
  readonly sessionId: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly sequence: number;
  readonly status: 'pending' | 'completed' | 'failed' | 'cancelled';
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** 工作区项目独立存在，画像关联只用于读取当前事实。 */
export interface AiProject {
  id: string;
  name: string;
  profileId: string | null;
  profileProjectId: string | null;
  roots: string[];
}
/** 会话存储端口；事务回调只允许本地持久化，不包含模型调用。 */
export interface AiSessionRepository {
  transaction<T>(operation: () => T): T;
  list(query: string, archived: boolean, offset: number): readonly AiSession[];
  get(id: string): AiSession | null;
  create(session: AiSession): void;
  update(session: AiSession): void;
  projects(): AiProject[];
  saveProject(project: AiProject, now: number): void;
  deleteProject(id: string): void;
  /** 省略 before 读取完整历史；指定上界时最多返回 limit 条。 */
  messages(sessionId: string, before?: number, limit?: number): readonly AiMessage[];
  /** 只返回指定会话中的消息，禁止通过消息标识跨会话编辑。 */
  message(sessionId: string, id: string): AiMessage | null;
  insert(message: AiMessage): void;
  edit(id: string, content: string, expectedUpdatedAt: number, now: number): boolean;
  /** 仅推进指定版本的助手消息，旧请求收尾不影响后续重试。 */
  transition(
    message: AiMessage,
    status: AiMessage['status'],
    content: string,
    now: number,
  ): boolean;
  delete(id: string): void;
}
