import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { getWebContainer } from '../../src/server/container.js';
import { AiConversations } from './ai-conversations.js';
import { InterviewSectionNav } from './interview-section-nav.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '面试准备' };

export default async function InterviewPage(): Promise<ReactElement> {
  const container = await getWebContainer();
  const { defaultId, items } = container.services.aiPrompts.list();
  return (
    <main id="main-content" tabIndex={-1}>
      <InterviewSectionNav />
      <AiConversations
        roles={{ defaultId, items: items.map(({ id, name }) => ({ id, name })) }}
        sessions={container.services.aiSessions.list()}
        projects={container.services.aiSessions.projects()}
      />
    </main>
  );
}
