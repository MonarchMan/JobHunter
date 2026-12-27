import { readDiscovery, sampleClient } from './offline-http.js';
import { parseId } from '@jobhunter/common/domain';
import type { DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import {
  createEnvisionSocialAdapter,
  socialEntry,
} from '../../src/sources/companies/envision-energy/social.js';
import type { RequiredJsonConfig } from '../../src/sources/shared/required-json/adapter.js';
import { describe, expect, it } from 'vitest';
import { parseGrowattPage } from '../../src/sources/companies/growatt/runtime.js';
import { parseXupaiPage } from '../../src/sources/companies/xupai/runtime.js';

import { growatt, xupai } from '../fixtures/new-energy-public-portals.js';

describe('新能源企业自建招聘列表', () => {
  it('古瑞瓦特按官网下一页导航读取短页，跳号时报告解析错误', () => {
    expect(parseGrowattPage(growatt, 1)).toMatchObject({
      records: [{ title: '测试工程师', place: '深圳', description: '负责样机测试。' }],
      hasNext: true,
    });
    expect(() => parseGrowattPage(growatt.replace('page=2', 'page=4'), 1)).toThrow(/不连续/);
  });

  it('旭派只认职位列表内的真实卡片，空页、错页、验证页分别处理', () => {
    expect(parseXupaiPage(xupai, 1)).toEqual({ records: [], hasNext: false, total: null });
    const card =
      '<li><h3>测试工程师</h3><button data-jobid="42"></button><div class="met-editor">负责测试</div></li>';
    expect(parseXupaiPage(xupai.replace('</ul>', card + '</ul>'), 1).records).toMatchObject([
      { id: '42', title: '测试工程师', description: '负责测试' },
    ]);
    expect(() => parseXupaiPage(xupai, 2)).toThrow(/页码/);
    expect(() => parseXupaiPage('<html>访问验证</html>', 1)).toThrow();
  });
});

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
    http: sampleClient((request) => {
      const next = request.url.includes('jobOffset=1');
      const href = `${socialEntry}/JobDetail/Engineer/${next ? '2' : '1'}`;
      const pager = next ? '' : '<a href="?jobOffset=1">Next</a>';
      const list = `<h3 class="article__header__text__title"><a href="${href}">Engineer</a></h3><div class="list-controls--bottom">300 results ${pager}</div>`;
      return request.url.includes('/JobDetail/') ? detail : list;
    }, 'text/html'),
  };
}
describe('远景独立社招官网', () => {
  it('从实际下一页取得两个官网 ID，拒绝错配详情并读取正式正文与国家栏', async () => {
    const adapter = createEnvisionSocialAdapter();
    const {
      jobs: [first],
      complete,
    } = await readDiscovery(adapter, context(1));
    expect(complete).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      pages: 2,
      discoveredCount: 2,
    });
    if (!first || !adapter.fetchDetail) throw new Error('Expected first job.');
    await expect(adapter.fetchDetail(first, context(1))).resolves.toMatchObject({
      externalJobId: '1',
      title: 'Test Engineer',
      locations: ['Berlin', '海外·德国'],
      description: 'Build a test fixture.',
      detailUrl: socialEntry + '/JobDetail/Engineer/1',
    });
    await expect(adapter.fetchDetail(first, context(2))).rejects.toThrow(/identity/);
  });
});
