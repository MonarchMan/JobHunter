import { JobNotFoundError } from '@jobhunter/recruitment/jobs/job-query-service';
import { MatchAnalysis } from './match-analysis.js';
import type { Metadata } from 'next';
import type { WebJobDetail } from '@jobhunter/matching/contracts/web';
import { notFound } from 'next/navigation.js';
import { Fragment, type ReactElement } from 'react';
import { JobStatus } from '../job-status.js';
import { JobViewActivity } from '../job-view-activity.js';
import { getWebQueries } from '../../../src/server/web-queries.js';
import { browserTestRenderDelay } from '../../../src/server/browser-test-render-delay.js';
import { firstSearchParameter, type SearchParameterSource } from '../../../src/server/job-query.js';
import { JobScoreAction } from '../job-score-action.js';
import { CompanyLogo } from '../../components/company-logo.js';
import { safeReturnHref } from '../../../src/shared/context-navigation.js';
import { NavigationLink } from '../../components/layout/navigation-pending.js';
import { PageHeader } from '../../components/layout/page-header.js';
import { renderSection } from '../../components/layout/render-section.js';
import { isDevelopmentPlaceholder } from '../../../src/server/dev-route-placeholder.js';
import { SectionLoading } from '../../components/layout/section-loading.js';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '职位详情' };

interface JobDetailPageProperties {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: Promise<SearchParameterSource>;
}

const adviceStatusLabels = {
  not_requested: '尚未生成',
  pending: '生成中',
  failed: '生成失败',
} as const;

/** 未提供或仅含空白的职位属性统一显示占位符。 */
function formatJobFact(value: string | null): string {
  const text = value?.trim() ?? '';
  return text.length > 0 ? text : '—';
}

/** 求职建议可随评分显示，也可在仅生成建议时独立显示。 */
function JobAdviceBlock({
  advice,
}: {
  readonly advice: WebJobDetail['matches'][number]['advice'];
}): ReactElement {
  return (
    <section className={styles.adviceBlock}>
      <h3>Agent 建议</h3>
      {advice.status === 'available' ? (
        <div className={styles.adviceList}>
          {advice.content.highlights.length > 0 && (
            <div>
              <h4>亮点</h4>
              <p>{advice.content.highlights[0]?.text}</p>
            </div>
          )}
          {advice.content.gaps.length > 0 && (
            <div>
              <h4>缺口</h4>
              <p>{advice.content.gaps[0]?.text}</p>
            </div>
          )}
          {advice.content.preparation.length > 0 && (
            <div>
              <h4>准备建议</h4>
              <ul>
                {advice.content.preparation.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="muted">{adviceStatusLabels[advice.status]}</p>
      )}
    </section>
  );
}

/** 保留返回入口，实际职位名称和正文等到合法详情返回后再显示。 */
export default async function JobDetailPage({
  params,
  searchParams,
}: JobDetailPageProperties): Promise<ReactElement | null> {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  // 开发宿主只加载路由代码。占位段不可能是职位 UUID，不进入查询或浏览记录流程。
  if (isDevelopmentPlaceholder(id)) return null;
  const profile = firstSearchParameter(query, 'profile');
  // 1、仅接受已知业务页面，保留来自列表或任务的真实上下文。
  const returnTo = safeReturnHref(firstSearchParameter(query, 'returnTo'));
  const returnHref =
    returnTo ?? (profile ? `/jobs?profile=${encodeURIComponent(profile)}` : '/jobs');
  return (
    <main id="main-content" tabIndex={-1}>
      <NavigationLink className={styles.backLink} href={returnHref}>
        {returnHref === '/jobs' || returnHref.startsWith('/jobs?')
          ? '← 返回职位列表'
          : '← 返回上一页'}
      </NavigationLink>
      <Fragment key={id}>
        {renderSection(
          renderJobDetail(id, profile),
          <>
            <PageHeader title="职位详情" />
            <SectionLoading label="正在加载职位详情" />
          </>,
        )}
      </Fragment>
    </main>
  );
}

/** 平台职位存在且实际展示后才挂载浏览记录。 */
async function renderJobDetail(id: string, profile: string | undefined): Promise<ReactElement> {
  await browserTestRenderDelay('job-detail');
  const { webJobDetails, webProfiles } = await getWebQueries();
  let job: WebJobDetail;
  try {
    job = webJobDetails.get(id, profile);
  } catch (error) {
    if (error instanceof JobNotFoundError) notFound();
    throw error;
  }
  const currentProfileVersionId = profile ?? webProfiles.list()[0]?.currentVersionId ?? undefined;
  return (
    <>
      {job.sourceKind === 'platform' ? <JobViewActivity key={job.id} jobId={job.id} /> : null}
      <header className={styles.heading}>
        <div>
          <div className={styles.company}>
            <CompanyLogo name={job.companyName} />
            <p className="eyebrow">{job.companyName}</p>
          </div>
          <h1>{job.title}</h1>
          <p>{[job.department, job.jobSubfamily, ...job.locations].filter(Boolean).join(' · ')}</p>
        </div>
        <div className={styles.actions}>
          <JobStatus status={job.status} />
          <a
            className="button-primary"
            href={job.applyUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            投递 ↗
          </a>
          <a
            className="button-secondary"
            href={job.detailUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            详情 ↗
          </a>
          <JobScoreAction jobIds={[job.id]} profileVersionId={currentProfileVersionId} showHint />
        </div>
      </header>
      <section className={styles.grid}>
        <article className="panel-block">
          <h2 className={styles.descriptionHeading}>职位描述</h2>
          <div className={styles.description}>{job.description}</div>
          <dl className="facts">
            <div>
              <dt>经验</dt>
              <dd>{formatJobFact(job.experienceText)}</dd>
            </div>
            <div>
              <dt>学历</dt>
              <dd>{formatJobFact(job.educationText)}</dd>
            </div>
            <div>
              <dt>用工类型</dt>
              <dd>{formatJobFact(job.employmentType)}</dd>
            </div>
            <div>
              <dt>最近确认</dt>
              <dd>
                <time dateTime={job.lastSeenAt}>
                  {new Intl.DateTimeFormat('zh-CN').format(new Date(job.lastSeenAt))}
                </time>
              </dd>
            </div>
          </dl>
        </article>
      </section>
      <section aria-labelledby="matching-title">
        <div className="section-heading">
          <h2 id="matching-title">匹配与建议</h2>
        </div>
        {job.standaloneAdvice && (
          <article className={styles.matchCard}>
            <JobAdviceBlock advice={{ status: 'available', content: job.standaloneAdvice }} />
          </article>
        )}
        {job.matches.length === 0 && !job.standaloneAdvice ? (
          <div className="empty-state">
            <h3>尚无匹配结果</h3>
            <p>请先为当前个人资料执行匹配。</p>
          </div>
        ) : (
          job.matches.map((match) => (
            <article className={styles.matchCard} key={match.id}>
              <header>
                <div>
                  <div className={styles.scoreHeading}>
                    <span>
                      {match.components.some((item) => item.dimension === 'qualification') &&
                      !match.components.some((item) => item.dimension === 'model')
                        ? '条件评分'
                        : match.components.length === 1 &&
                            match.components[0]?.dimension === 'model'
                          ? '模型评分'
                          : '综合评分'}
                    </span>
                    <strong>{match.totalScore.toFixed(1)} 分</strong>
                  </div>
                  <span>
                    {
                      { eligible: '符合资格', excluded: '不符合资格', uncertain: '资格待确认' }[
                        match.filterStatus
                      ]
                    }
                  </span>
                </div>
              </header>
              <MatchAnalysis match={match} />
              {!job.standaloneAdvice && <JobAdviceBlock advice={match.advice} />}
            </article>
          ))
        )}
      </section>
    </>
  );
}
