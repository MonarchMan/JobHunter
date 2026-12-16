import type { Metadata } from 'next';

export const metadata: Metadata = { title: '职位' };

/** 列表由根布局的 jobList 插槽持有，详情页仍属于普通路由。 */
export default function JobsPage(): null {
  return null;
}
