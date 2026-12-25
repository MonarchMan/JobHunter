import type Database from 'better-sqlite3';
import type { AiProject, AiMessage, AiSession, AiSessionRepository } from '../ports/ai-sessions.js';

const sessionColumns =
  'id,prompt_id AS promptId,project_id AS projectId,pinned_at AS pinnedAt,archived_at AS archivedAt,last_message_at AS lastMessageAt,title,created_at AS createdAt,updated_at AS updatedAt';
const messageColumns = `id,session_id AS sessionId,role,content,sequence,status,
  created_at AS createdAt,updated_at AS updatedAt`;

/** 持久化通用会话及消息；所有序号分配由同一个短事务保护。 */
export class SqliteAiSessionRepository implements AiSessionRepository {
  public constructor(private readonly db: Database.Database) {}
  /** 将消息变更放入同一立即事务，阻止并发请求分配重复序号。 */
  public transaction<T>(operation: () => T): T {
    return this.db.transaction(operation).immediate();
  }
  /** 默认使用活动索引，仅在搜索时检查消息正文。 */
  public list(query: string, archived: boolean, offset: number): AiSession[] {
    const search = query
      ? 'AND (instr(lower(title),lower(@query)) OR EXISTS(SELECT 1 FROM ai_messages m WHERE m.session_id=ai_sessions.id AND instr(lower(m.content),lower(@query))))'
      : '';
    return this.db
      .prepare(
        `SELECT ${sessionColumns} FROM ai_sessions WHERE (archived_at IS NOT NULL)=@archived ${search}
 ORDER BY pinned_at DESC,coalesce(last_message_at,created_at) DESC,id LIMIT 30 OFFSET @offset`,
      )
      .all({ query, archived: Number(archived), offset }) as AiSession[];
  }
  /** 读取指定会话；删除后返回空，不重新创建隐式会话。 */
  public get(id: string): AiSession | null {
    return (
      (this.db.prepare(`SELECT ${sessionColumns} FROM ai_sessions WHERE id=?`).get(id) as
        AiSession | undefined) ?? null
    );
  }
  /** 角色只在首次写入时指定。 */
  public create(session: AiSession): void {
    this.db
      .prepare(
        'INSERT INTO ai_sessions(id,prompt_id,title,project_id,created_at,updated_at) VALUES(@id,@promptId,@title,@projectId,@createdAt,@updatedAt)',
      )
      .run(session);
  }
  /** 组织操作不覆盖角色、消息时间。 */
  public update(session: AiSession): void {
    this.db
      .prepare(
        'UPDATE ai_sessions SET title=@title,project_id=@projectId,pinned_at=@pinnedAt,archived_at=@archivedAt,updated_at=@updatedAt WHERE id=@id',
      )
      .run(session);
  }
  /** 一次读取项目及其路径，保留未关联目录的项目。 */
  public projects(): AiProject[] {
    const rows = this.db
      .prepare(
        `SELECT p.id,p.name,p.profile_id IS NOT NULL AND p.created_at=p.updated_at AS imported,p.profile_id AS profileId,p.profile_project_id AS profileProjectId,
 (SELECT json_group_array(path ORDER BY position) FROM project_roots WHERE project_id=p.id) AS paths
 FROM projects p ORDER BY p.created_at,p.id`,
      )
      .all() as (Omit<AiProject, 'roots'> & { paths: string; imported: number })[];
    // 仅裁剪画像自动生成的名称，用户编辑的标题可包含冒号。
    return rows.map(({ paths, imported, ...row }) => ({
      ...row,
      name: imported ? (/^([^:：]*[^:：\s])\s*[:：]/u.exec(row.name)?.[1] ?? row.name) : row.name,
      roots: JSON.parse(paths) as string[],
    }));
  }
  /** 仅修改工作区名称与目录，保留画像来源。 */
  public saveProject(project: AiProject, now: number): void {
    this.db
      .prepare(
        'INSERT INTO projects(id,name,created_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,updated_at=MAX(projects.updated_at+1,excluded.updated_at)',
      )
      .run(project.id, project.name, now, now);
    this.db.prepare('DELETE FROM project_roots WHERE project_id=?').run(project.id);
    const insert = this.db.prepare('INSERT INTO project_roots VALUES(?,?,?)');
    project.roots.forEach((path, index) => insert.run(project.id, index, path));
  }
  /** 外键解除会话归属，保留历史。 */
  public deleteProject(id: string): void {
    this.db.prepare('DELETE FROM projects WHERE id=?').run(id);
  }
  /** 展示从指定序号向前取一页，生成时读取完整历史。 */
  public messages(sessionId: string, before?: number, limit = 50): AiMessage[] {
    if (before !== undefined)
      return (
        this.db
          .prepare(
            `SELECT ${messageColumns} FROM ai_messages WHERE session_id=? AND sequence<? ORDER BY sequence DESC LIMIT ?`,
          )
          .all(sessionId, before, limit) as AiMessage[]
      ).reverse();
    return this.db
      .prepare(`SELECT ${messageColumns} FROM ai_messages WHERE session_id=? ORDER BY sequence`)
      .all(sessionId) as AiMessage[];
  }
  /** 按主键定位后核对归属，不读取同一会话的其他正文。 */
  public message(sessionId: string, id: string): AiMessage | null {
    const row = this.db
      .prepare(`SELECT ${messageColumns} FROM ai_messages WHERE id=? AND session_id=?`)
      .get(id, sessionId);
    return (row as AiMessage | undefined) ?? null;
  }
  /** 追加消息并推进会话更新时间，调用方必须持有事务。 */
  public insert(message: AiMessage): void {
    this.db
      .prepare(
        'INSERT INTO ai_messages(id,session_id,role,content,sequence,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
      )
      .run(
        message.id,
        message.sessionId,
        message.role,
        message.content,
        message.sequence,
        message.status,
        message.createdAt,
        message.updatedAt,
      );
    this.db
      .prepare('UPDATE ai_sessions SET last_message_at=?,updated_at=MAX(updated_at+1,?) WHERE id=?')
      .run(message.createdAt, message.updatedAt, message.sessionId);
  }
  /** 乐观更新用户内容，取消未完成回复，不复制旧回答。 */
  public edit(id: string, content: string, expectedUpdatedAt: number, now: number): boolean {
    const result = this.db
      .prepare(
        "UPDATE ai_messages SET content=?,updated_at=MAX(updated_at+1,?) WHERE id=? AND role='user' AND updated_at=?",
      )
      .run(content, now, id, expectedUpdatedAt);
    if (!result.changes) return false;
    this.db
      .prepare(
        "UPDATE ai_messages SET status='cancelled',updated_at=MAX(updated_at+1,?) WHERE session_id=(SELECT session_id FROM ai_messages WHERE id=?) AND status IN ('pending','failed')",
      )
      .run(now, id);
    this.db
      .prepare(
        'UPDATE ai_sessions SET updated_at=MAX(updated_at+1,?) WHERE id=(SELECT session_id FROM ai_messages WHERE id=?)',
      )
      .run(now, id);
    return true;
  }
  /** 更新时间是生成令牌；只允许当前请求收尾或显式重试未成功的消息。 */
  public transition(
    message: AiMessage,
    status: AiMessage['status'],
    content: string,
    now: number,
  ): boolean {
    return (
      this.db
        .prepare(
          "UPDATE ai_messages SET status=?,content=?,updated_at=MAX(updated_at+1,?) WHERE id=? AND session_id=? AND updated_at=? AND role='assistant' AND status<>'completed'",
        )
        .run(status, content, now, message.id, message.sessionId, message.updatedAt).changes > 0
    );
  }
  /** 删除会话及其消息，外键解除模型请求关联而保留账本。 */
  public delete(id: string): void {
    this.db.prepare('DELETE FROM ai_sessions WHERE id=?').run(id);
  }
}
