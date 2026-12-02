import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import {
  createEnvisionSocialAdapter,
  socialEntry,
} from '../../src/sources/companies/envision-energy/social.js';
import type { RequiredJsonConfig } from '../../src/sources/shared/required-json/adapter.js';

/** 合成 Avature 分页与职位正文，只暴露真实网页结构需要的节点。 */
function context(canonicalId: number): DiscoverContext<RequiredJsonConfig> {
  const field = (name: string, value: string): string =>
    `<div class="article__content__view__field"><div>${name}</div><div>${value}</div></div>`;
  const detail =
    `<meta property="og:url" content="${socialEntry}/JobDetail/Engineer/${String(canonicalId)}">` +
    field('Name', 'Test Engineer') +
    field('Job Responsibility', 'Build a test fixture.') +
    field('Country', 'Germany') +
    field('City', 'Berlin');
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000227', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000681', 'JobSource'),
    requestId: 'fixture',
    config: { maximumPages: 3 },
    cursor: null,
    signal: new AbortController().signal,
    timeoutMs: 100,
    http: {
      request<T>(request: SourceHttpRequest) {
        const next = request.url.includes('jobOffset=1');
        const href = `${socialEntry}/JobDetail/Engineer/${next ? '2' : '1'}`;
        const pager = next ? '' : '<a href="?jobOffset=1">Next</a>';
        const list = `<h3 class="article__header__text__title"><a href="${href}">Engineer</a></h3><div class="list-controls--bottom">300 results ${pager}</div>`;
        return Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers(),
          body: request.url.includes('/JobDetail/') ? detail : list,
        } as SourceHttpResponse<T>);
      },
    },
  };
}

describe('远景独立社招官网', () => {
  it('从实际下一页取得两个官网 ID，拒绝错配详情并读取正式正文与国家栏', async () => {
    const adapter = createEnvisionSocialAdapter();
    const events = [];
    for await (const event of adapter.discover(context(1))) events.push(event);
    expect(events.at(-1)).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      pages: 2,
      discoveredCount: 2,
    });
    const first = events[0];
    if (first?.type !== 'job' || !adapter.fetchDetail) throw new Error('Expected first job.');
    await expect(adapter.fetchDetail(first.job, context(1))).resolves.toMatchObject({
      externalJobId: '1',
      title: 'Test Engineer',
      locations: ['Berlin', '海外·德国'],
      description: 'Build a test fixture.',
      detailUrl: socialEntry + '/JobDetail/Engineer/1',
    });
    await expect(adapter.fetchDetail(first.job, context(2))).rejects.toThrow(/identity/);
  });
});
