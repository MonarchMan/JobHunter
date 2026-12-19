import { useQuery } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import type { WebSource } from '@jobhunter/recruitment/contracts/web';
import { readPage } from '../../src/client/query-client.js';
import { jobStatusLabels } from '../components/status-labels.js';
import { TruncatedText } from '../components/lists/truncated-text.js';
import styles from './company-source-card.module.css';

/** 仅随详情挂载。按物理来源隔离查询，切换来源时不沿用上一项的数字。 */
export function SourceJobCounts({ source }: { source: WebSource }): ReactElement {
  const counts = useQuery({
    queryKey: ['sourceJobCounts', source.id],
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const [data, { webSourceJobCountsSchema }] = await Promise.all([
        readPage<unknown>(`/api/sources/${source.id}/job-counts`, signal),
        import('@jobhunter/recruitment/contracts/web'),
      ]);
      return webSourceJobCountsSchema.parse(data);
    },
  });
  if (counts.isError) {
    return (
      <div className={styles.countsError} role="alert">
        职位统计加载失败
        <button type="button" className="button-link" onClick={() => void counts.refetch()}>
          重试
        </button>
      </div>
    );
  }

  // 最近同步只补充实际新增的职位，发现、更新及恢复均不计入新增。
  const created = source.latestRun?.stats.created ?? 0;
  return (
    <dl className={styles.jobCounts} aria-label="职位统计" aria-busy={counts.isPending}>
      <div>
        <dt>职位总数</dt>
        <dd>
          {counts.data?.total ?? '—'}
          {counts.data && created > 0 ? (
            <TruncatedText
              className={styles.createdCount ?? ''}
              value={`(+${String(created)})`}
              tooltip={`最近一次同步新增 ${String(created)} 个职位`}
            />
          ) : null}
        </dd>
      </div>
      {(['active', 'stale', 'closed'] as const).map((status) => (
        <div key={status} data-status={status}>
          <dt>{jobStatusLabels[status]}</dt>
          <dd>{counts.data?.[status] ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
