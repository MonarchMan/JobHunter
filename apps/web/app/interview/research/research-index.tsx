'use client';

import { SearchButton } from '../../components/forms/search-button.js';
import { NavigationForm } from '../../components/forms/navigation-form.js';
import { NavigationLink } from '../../components/layout/navigation-pending.js';
import { withReturnHref } from '../../../src/shared/context-navigation.js';

import type {
  CommunityExperienceFilter,
  CommunityExperienceSummary,
  ExperienceResearchDetail,
  ExperienceResearchRequestSummary,
} from '@jobhunter/user/interview';
import { useRouter, useSearchParams } from 'next/navigation.js';
import type { ReactElement, SyntheticEvent } from 'react';
import { useRef, useState } from 'react';
import { mutationHeaders } from '../../../src/client/csrf.js';
import { DatePicker } from '../../components/forms/date-picker.js';
import { NumberField } from '../../components/forms/number-field.js';
import { Icon } from '../../components/ui-icon.js';
import { CommunityExperienceRecord } from './community-experience-record.js';
import styles from './research-index.module.css';

interface ApiEnvelope<T> {
  readonly data?: T;
  readonly error?: { readonly message?: string };
}

const requestStateLabels = {
  ready: '待执行',
  needs_review: '待审核',
  completed: '已完成',
} as const;

const taskStateLabels = {
  pending: '已排队',
  running: '执行中',
} as const;

function splitList(value: FormDataEntryValue | null): string[] {
  return typeof value === 'string'
    ? value
        .split(/[,，、\n]/)
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function textValue(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

function formatTime(value: string | number): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export function ResearchIndex({
  maximumQuestionsPerSource,
  requests,
  accepted,
  acceptedFilter,
  acceptedFacets,
  acceptedTotal,
  returnTo,
}: Readonly<{
  maximumQuestionsPerSource: number;
  requests: readonly ExperienceResearchRequestSummary[];
  accepted: readonly CommunityExperienceSummary[];
  acceptedFilter: CommunityExperienceFilter;
  acceptedFacets: Readonly<{
    companies: readonly string[];
    roles: readonly string[];
    stages: readonly string[];
  }>;
  acceptedTotal: number;
  returnTo?: string | undefined;
}>): ReactElement {
  const router = useRouter();
  const query = useSearchParams().toString();
  const researchHref = (id: string): string =>
    withReturnHref(`/interview/research/${id}`, query ? `/interview/research?${query}` : null);
  const targetRoles = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: SyntheticEvent<HTMLFormElement, SubmitEvent>): Promise<void> => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const roles = splitList(form.get('targetRoles'));
    const dateFrom = textValue(form, 'dateFrom');
    const dateTo = textValue(form, 'dateTo');
    if (roles.length === 0) {
      setError('至少填写一个目标岗位。');
      queueMicrotask(() => targetRoles.current?.focus());
      return;
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError('结束日期不能早于开始日期。');
      queueMicrotask(() => feedbackRef.current?.focus());
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/interview/research', {
        method: 'POST',
        headers: await mutationHeaders(),
        body: JSON.stringify({
          targetRoles: roles,
          companies: splitList(form.get('companies')),
          locations: splitList(form.get('locations')),
          levels: splitList(form.get('levels')),
          stages: splitList(form.get('stages')),
          dateFrom: dateFrom || null,
          dateTo: dateTo || null,
          language: textValue(form, 'language'),
          maxSources: Number(textValue(form, 'maxSources')),
          maxQuestionsPerSource: Number(textValue(form, 'maxQuestionsPerSource')),
          allowedDomains: splitList(form.get('allowedDomains')),
          blockedDomains: splitList(form.get('blockedDomains')),
        }),
      });
      const result = (await response.json()) as ApiEnvelope<{
        readonly detail: ExperienceResearchDetail;
        readonly deduplicated: boolean;
      }>;
      if (!response.ok || !result.data) {
        throw new Error(result.error?.message ?? '无法创建网友面经研究请求。');
      }
      router.push(researchHref(result.data.detail.request.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法创建网友面经研究请求。');
      setBusy(false);
      queueMicrotask(() => feedbackRef.current?.focus());
    }
  };

  return (
    <div className={styles.root}>
      <section className={styles.planner} aria-labelledby="research-plan-title">
        <h2 id="research-plan-title">新建研究</h2>
        <form
          className={styles.briefForm}
          noValidate
          aria-busy={busy}
          onSubmit={(event) => void submit(event)}
        >
          <div className={styles.quickFields}>
            <label htmlFor="research-target-roles">
              <span>
                目标岗位{' '}
                <span className={styles.required} aria-hidden="true">
                  *
                </span>
              </span>
              <input
                ref={targetRoles}
                id="research-target-roles"
                name="targetRoles"
                defaultValue={returnTo ? acceptedFilter.role : undefined}
                required
                maxLength={1_200}
                aria-invalid={error?.includes('目标岗位') ?? false}
                placeholder="后端工程师、Java 工程师"
              />
            </label>
            <label>
              目标公司
              <input
                name="companies"
                defaultValue={returnTo ? acceptedFilter.company : undefined}
                maxLength={2_400}
                placeholder="字节跳动、美团"
              />
            </label>
            <button type="submit" disabled={busy} aria-busy={busy} className={styles.create}>
              <Icon name="plus" size={16} />
              {busy ? '正在创建…' : '创建研究'}
            </button>
          </div>
          <details className={styles.advanced}>
            <summary>
              更多条件 <Icon name="chevronDown" size={15} />
            </summary>
            <div className={styles.fieldGrid}>
              <label>
                地点
                <input name="locations" maxLength={2_400} placeholder="上海、杭州" />
              </label>
              <label>
                职级
                <input name="levels" maxLength={800} placeholder="校招、3–5 年" />
              </label>
              <label>
                面试阶段
                <input name="stages" maxLength={800} placeholder="技术一面、系统设计" />
              </label>
              <DatePicker label="最早发布日期" name="dateFrom" />
              <DatePicker label="最晚发布日期" name="dateTo" />
              <label>
                结果语言
                <select name="language" defaultValue="zh-CN">
                  <option value="zh-CN">简体中文</option>
                  <option value="en">English</option>
                </select>
              </label>
              <label>
                最多来源数
                <NumberField
                  label="最多来源数"
                  name="maxSources"
                  min={1}
                  max={20}
                  defaultValue={8}
                />
              </label>
              <label>
                每个来源最多问题数
                <NumberField
                  label="每个来源最多问题数"
                  name="maxQuestionsPerSource"
                  min={1}
                  max={maximumQuestionsPerSource}
                  defaultValue={maximumQuestionsPerSource}
                />
              </label>
              <label>
                只允许这些域名（可选）
                <input name="allowedDomains" maxLength={7_600} placeholder="nowcoder.com" />
              </label>
              <label>
                排除这些域名（可选）
                <input name="blockedDomains" maxLength={7_600} placeholder="example.com" />
              </label>
            </div>
          </details>
          {error ? (
            <p ref={feedbackRef} className="form-feedback error" role="alert" tabIndex={-1}>
              {error}
            </p>
          ) : null}
        </form>
      </section>

      <div className={styles.collections}>
        <section className={styles.archive} aria-labelledby="research-requests-title">
          <header className={styles.sectionHeading}>
            <div>
              <h2 id="research-requests-title">研究请求</h2>
            </div>
            <span>{requests.length} 项</span>
          </header>
          {requests.length > 0 ? (
            <ol className={styles.requestList}>
              {requests.map(({ request, currentTask }) => (
                <li key={request.id}>
                  <NavigationLink href={researchHref(request.id)} pendingUnderline={false}>
                    <span className={styles.requestCopy}>
                      <strong>{request.brief.targetRoles.join(' / ')}</strong>
                      <small>
                        {[
                          ...request.brief.companies,
                          ...request.brief.locations,
                          formatTime(request.updatedAt),
                        ].join(' · ')}
                      </small>
                    </span>
                    <span className={styles.requestStatus} data-state={request.state}>
                      {/* 旧任务的取消/失败结果不应盖过后续手动审核完成的请求状态。 */}
                      {currentTask?.status === 'pending' || currentTask?.status === 'running'
                        ? `${taskStateLabels[currentTask.status]} · `
                        : ''}
                      {requestStateLabels[request.state]}
                    </span>
                    <Icon name="chevronRight" size={16} />
                  </NavigationLink>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.emptyCopy}>
              <Icon name="search" size={21} />
              暂无研究请求
            </p>
          )}
        </section>

        <section className={styles.acceptedArchive} aria-labelledby="accepted-community-title">
          <header className={styles.sectionHeading}>
            <div>
              <h2 id="accepted-community-title">已接受的网友面经</h2>
            </div>
            <span>
              {accepted.length === acceptedTotal
                ? `${String(accepted.length)} 份`
                : `${String(accepted.length)} / ${String(acceptedTotal)} 份`}
            </span>
          </header>
          {acceptedTotal > 0 ? (
            <NavigationForm
              key={JSON.stringify(acceptedFilter)}
              className={styles.archiveFilters}
              action="/interview/research"
              noValidate
            >
              {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
              <label>
                公司
                <select name="company" defaultValue={acceptedFilter.company ?? ''}>
                  <option value="">全部公司</option>
                  {acceptedFacets.companies.map((company) => (
                    <option key={company} value={company}>
                      {company}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                岗位
                <select name="role" defaultValue={acceptedFilter.role ?? ''}>
                  <option value="">全部岗位</option>
                  {acceptedFacets.roles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                阶段
                <select name="stage" defaultValue={acceptedFilter.stage ?? ''}>
                  <option value="">全部阶段</option>
                  {acceptedFacets.stages.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.filterActions}>
                <SearchButton />
                {Object.keys(acceptedFilter).length > 0 ? (
                  <NavigationLink
                    className="button-secondary"
                    href={withReturnHref('/interview/research', returnTo ?? null)}
                  >
                    清除
                  </NavigationLink>
                ) : null}
              </div>
            </NavigationForm>
          ) : null}
          {accepted.length > 0 ? (
            <div className={styles.experienceStack}>
              {accepted.map((summary) => (
                <CommunityExperienceRecord
                  key={summary.experience.id}
                  experience={summary.experience}
                  questions={summary.questions}
                  occurrenceCounts={summary.occurrenceCounts}
                  compact
                />
              ))}
            </div>
          ) : (
            <p className={styles.emptyCopy}>
              <Icon name="interview" size={21} />
              {acceptedTotal > 0 ? '没有符合筛选条件的面经' : '暂无已接受的面经'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
