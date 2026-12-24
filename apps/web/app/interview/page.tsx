import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { getSessionServices } from '../../src/server/ai-session-http.js';
import { AiConversations } from './ai-conversations.js';
import { InterviewSectionNav } from './interview-section-nav.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '面试准备' };

export default async function InterviewPage(): Promise<ReactElement> {
  const { aiPrompts, aiSessions } = await getSessionServices();
  const { defaultId, items } = aiPrompts.list();
  const sessions = aiSessions.list();
  const first = sessions[0];
  return (
    <main id="main-content" tabIndex={-1}>
      <InterviewSectionNav />
      <AiConversations
        roles={{ defaultId, items: items.map(({ id, name }) => ({ id, name })) }}
        sessions={sessions}
        initialDetail={first ? aiSessions.detail(first.id, Number.MAX_SAFE_INTEGER) : null}
        projects={aiSessions.projects()}
      />
    </main>
  );
}
