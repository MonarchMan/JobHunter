import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import { createProtocolRuntime } from '../../src/sources/catalog/protocol-runtime.js';
import { companySourceMember as kurogame } from '../../src/sources/companies/kurogame/catalog.js';
import { companySourceMember as papegames } from '../../src/sources/companies/papegames/catalog.js';
import { companySourceMember as centurygame } from '../../src/sources/companies/centurygame/catalog.js';
import { companySourceMember as bingchuan } from '../../src/sources/companies/bingchuan/catalog.js';

/** 在同一个校园门户内用合成职位验证项目映射，标题故意不携带招聘性质。 */
async function readKuroProjects(channel: string, projects: string[]): Promise<string[]> {
  const registry = new AdapterRegistry();
  for (const register of Object.values(createProtocolRuntime(kurogame).adapters))
    register(registry);
  const { adapter, config } = registry.resolve('kurogame.' + channel, {});
  const results: string[] = [];
  const base = 'https://kurogame.jobs.feishu.cn/campus/position/';
  const records = projects.map((name, index) => ({
    id: String(index + 1),
    title: '游戏系统策划',
    description: '负责游戏系统设计。',
    detailUrl: base + String(index + 1) + '/detail',
    recruit_type: null,
    job_subject: { name: { zh_cn: name } },
  }));
  for await (const event of adapter.discover({
    companyId: parseId('018f0000-0000-7000-8000-000000000513', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000001834', 'JobSource'),
    requestId: 'game-test',
    config,
    cursor: null,
    signal: new AbortController().signal,
    timeoutMs: 1000,
    http: { request: () => Promise.reject(new Error('Unexpected HTTP')) },
    page: {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      collect: () =>
        Promise.resolve({
          coverage: 'complete',
          pages: [{ page: 1, url: base + 'list', records, total: records.length, capturedAt: 0 }],
        }),
    },
  })) {
    if (event.type === 'job') results.push(event.job.externalJobId);
  }
  return results;
}

describe('游戏招聘渠道', () => {
  it('库洛按独立核实的官方项目分流，未知项目不能推断为普通校招', async () => {
    const projects = ['日常实习生招聘', '2027届秋季校园招聘'];
    await expect(readKuroProjects('intern', projects)).resolves.toEqual(['1']);
    await expect(readKuroProjects('campus', projects)).resolves.toEqual(['2']);
    await expect(readKuroProjects('campus', ['新设项目'])).rejects.toThrow(/project/);
  });

  it('叠纸日常实习和寒假实习分别从社招与校招入口读取，两个分区都需覆盖', () => {
    const sources = papegames.catalog.find((row) => row.channel.type === 'intern')?.sources;
    expect(sources).toMatchObject([
      {
        adapterKey: 'papegames.intern',
        baseUrl: 'https://career.papegames.com/campus/position/list',
        coverageRole: 'required',
      },
      {
        adapterKey: 'papegames.intern.social',
        baseUrl: 'https://career.papegames.com/social/position/list',
        coverageRole: 'required',
      },
    ]);
  });

  it('北森同一数字编码在点点互动代表精英校招，在冰川代表内部招聘', () => {
    const campus = centurygame.protocol.portals.find((portal) => portal.channel === 'campus');
    expect(campus).toMatchObject({
      categories: ['2', '4'],
      detailRouteByCategory: { '4': '4' },
    });
    const categories = bingchuan.protocol.portals.flatMap((portal) => portal.categories);
    expect(categories).toEqual(['3', '2', '1']);
  });
});
