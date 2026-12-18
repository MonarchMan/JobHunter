import type { ReactElement } from 'react';
import { ContextReturnLink } from '../../../components/layout/context-navigation.js';

export default function ResearchNotFound(): ReactElement {
  return (
    <main id="main-content" className="empty-state" tabIndex={-1}>
      <h1>找不到这份研究请求</h1>
      <p>它可能已被移除，或链接中的标识无效。你可以返回网友面经重新选择。</p>
      <ContextReturnLink fallback="/interview/research" className="button-primary">
        返回网友面经
      </ContextReturnLink>
    </main>
  );
}
