import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { currentSessionServices, getSessionServices } from '../../src/server/ai-session-http.js';
import type { AiWorkspaceRuntime } from '../../src/server/ai-workspace-runtime.js';
import { AiConversations } from './ai-conversations.js';
import { InterviewSectionNav } from './interview-section-nav.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '面试准备' };

/** 冷访问等到基础服务可用，后续直接生成本次请求的页面。 */
export default function InterviewPage(): ReactElement | Promise<ReactElement> {
  const ready = currentSessionServices();
  return ready ? renderWorkspace(ready) : getSessionServices().then(renderWorkspace);
}

/** 服务端只传选择器所需的角色信息和首个会话的最近一页。 */
function renderWorkspace({ aiPrompts, aiSessions }: AiWorkspaceRuntime): ReactElement {
  const { defaultId, items } = aiPrompts.list();
  const sessions = aiSessions.list();
  const first = sessions[0];
  const detail = first ? aiSessions.detail(first.id, Number.MAX_SAFE_INTEGER) : null;
  return (
    <main id="main-content" tabIndex={-1}>
      <InterviewSectionNav />
      <AiConversations
        roles={{ defaultId, items: items.map(({ id, name }) => ({ id, name })) }}
        sessions={sessions}
        initialDetail={
          detail && {
            session: detail.session,
            // 会话标识已在上层提供，气泡只需正文、顺序、状态和编辑版本。
            messages: detail.messages.map(({ id, role, content, sequence, status, updatedAt }) => ({
              id,
              role,
              content,
              sequence,
              status,
              updatedAt,
            })),
          }
        }
        projects={aiSessions.projects()}
      />
    </main>
  );
}
