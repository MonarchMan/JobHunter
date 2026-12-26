import type { WebProfileDetail } from '@jobhunter/user/contracts/web';
import type { ReactElement } from 'react';
import { VersionActions } from './version-actions.js';
import { fieldLabels, versionDifferences } from './version-differences.js';
import styles from './page.module.css';

const dateTime = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
});

/** 生效版本共用来源与变更摘要，最早保留的版本没有可比较的基线。 */
function VersionSummary({
  version,
  previous,
  source,
  current = false,
}: {
  readonly version: WebProfileDetail['current'];
  readonly previous: WebProfileDetail['current'] | undefined;
  readonly source: string | undefined;
  readonly current?: boolean;
}): ReactElement {
  const changes = previous
    ? versionDifferences(version, previous).map(([key]) => fieldLabels[key])
    : [];
  const number = <span className={styles.versionNumber}>V{version.versionNumber}</span>;
  return (
    <>
      <div className={styles.versionHeader}>
        {current ? <h2>当前版本 {number}</h2> : number}
        <div className={styles.versionMeta}>
          <time dateTime={version.createdAt}>{dateTime.format(new Date(version.createdAt))}</time>
          {current && (
            <VersionActions
              key={version.id}
              profile={version.effective}
              resumeDocumentId={version.resumeDocumentId}
            />
          )}
        </div>
      </div>
      <dl className={styles.versionFacts}>
        <dt>来源</dt>
        <dd>{source ? <bdi>{source}</bdi> : '—'}</dd>
        {changes.length > 0 && (
          <>
            <dt>变更</dt>
            <dd>{changes.join('、')}</dd>
          </>
        )}
      </dl>
    </>
  );
}

/** 只比较相邻的已生效版本，待确认及失效的提取候选均不进入历史列表。 */
export function ProfileVersions({
  detail,
  sources,
}: {
  readonly detail: WebProfileDetail;
  readonly sources: ReadonlyMap<string, string>;
}): ReactElement {
  const history = detail.versions.filter(
    (version) => !version.isCandidate && version.id !== detail.current.id,
  );
  return (
    <section className={styles.overview} data-profile-overview aria-label="简历版本">
      <article className={styles.current}>
        <VersionSummary
          current
          version={detail.current}
          previous={history[0]}
          source={sources.get(detail.current.id)}
        />
      </article>
      {history.length > 0 && (
        <article className={styles.history} aria-labelledby="profile-history-title">
          <h2 id="profile-history-title">历史版本</h2>
          <ol className={styles.versionList}>
            {history.map((version, index) => (
              <li key={version.id}>
                <VersionSummary
                  version={version}
                  previous={history[index + 1]}
                  source={sources.get(version.id)}
                />
              </li>
            ))}
          </ol>
        </article>
      )}
    </section>
  );
}
