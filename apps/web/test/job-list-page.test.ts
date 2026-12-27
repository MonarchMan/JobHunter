import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readJobsPage } from '../src/server/job-list-page.js';
import { safeReturnHref, withReturnHref } from '../src/shared/context-navigation.js';

const mocked = vi.hoisted(() => ({
  getWebQueries: vi.fn(),
  enabledJobSubfamilies: vi.fn(() => ['后端', '软件测试']),
  listJobs: vi.fn(() => ({
    items: [],
    nextCursor: null,
    page: { current: 1, total: 0, totalPages: 1, pageSize: 20 },
    hasPreviousPage: false,
    hasNextPage: false,
  })),
}));

vi.mock('../src/server/web-queries.js', () => ({ getWebQueries: mocked.getWebQueries }));

describe('job list industry directions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.getWebQueries.mockResolvedValue({
      settings: {
        get: () => ({
          jobListPreferences: { defaultSort: 'published_desc', rememberFilters: false },
        }),
      },
      webProfiles: { list: () => [] },
      extensions: { enabledJobSubfamilies: mocked.enabledJobSubfamilies },
      webSources: { companyNames: () => ['腾讯'] },
      webJobs: { list: mocked.listJobs },
    });
  });

  it('官网使用启用行业类别并清除失效旧筛选', async () => {
    const result = await readJobsPage({ subfamily: '模型预训练', pageSize: '20' });

    expect(result.subfamilies).toEqual(['后端', '软件测试']);
    expect(result.values.subfamily).toBe('');
    expect(result.search).toBe('pageSize=20');
    expect(mocked.listJobs).toHaveBeenCalledOnce();
    expect(mocked.listJobs.mock.calls[0]).not.toHaveProperty('0.jobSubfamilies');
  });

  it('平台保留完整类别和所选方向', async () => {
    const result = await readJobsPage({
      source: 'platform',
      subfamily: '模型预训练',
      pageSize: '20',
    });

    expect(result.subfamilies).toContain('模型预训练');
    expect(result.values.subfamily).toBe('模型预训练');
    expect(mocked.enabledJobSubfamilies).not.toHaveBeenCalled();
    expect(mocked.listJobs).toHaveBeenCalledWith(
      expect.objectContaining({ jobSubfamilies: ['模型预训练'] }),
    );
  });
});

it('keeps nested business filters and rejects unrelated or external return targets', () => {
  const origin = '/tasks?range=all&type=sourcing&taskPage=3&agentPage=2';
  const jobs = withReturnHref('/jobs?source=official&company=腾讯&page=2', origin);
  const detail = withReturnHref('/jobs/018f0000-0000-7000-8000-000000000401', jobs);
  const target = new URL(detail, 'http://localhost');
  expect(safeReturnHref(target.searchParams.get('returnTo'))).toBe(jobs);
  expect(new URL(jobs, 'http://localhost').searchParams.get('returnTo')).toBe(origin);
  for (const href of [
    'https://example.com/jobs',
    '//example.com/jobs',
    '/\\example.com/jobs',
    '/jobs/../api/tasks',
    'javascript:alert(1)',
  ])
    expect(safeReturnHref(href)).toBeNull();
});
