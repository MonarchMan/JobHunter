import { describe, expect, it } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';
import { offlineSources } from './offline-http.js';

const { context, discover, normalized } = offlineSources(createFirstPartySourceComposition());
const host = 'https://fibocom.zhiye.com';
const rows = [
  ['3', '实习', '战略规划实习生(J10001)'],
  ['1', '实习', '测试助手'],
  ['1', '全职', '软件实习生(J10002)'],
  ['1', '全职', '实习生招聘经理(J10003)'],
  ['1', '全职', '实习生培训导师'],
].map(([CategoryId, Kind, JobAdName], index) => ({
  ...manufacturingFixtures.beisen,
  Id: '018f0000-0000-4000-8000-00000000901' + String(index),
  CategoryId,
  Kind,
  JobAdName,
}));

describe('广和通官网（IRC-002）', () => {
  it('社招和实习合并查询，按性质和明确的实习生职称分流，详情地址使用发布栏目', async () => {
    const key = 'fibocom.intern';
    const ctx = context(key, (req) => {
      expect(req.url).toBe(host + '/api/Jobad/GetJobAdPageList');
      expect(JSON.parse(req.body ?? '{}')).toMatchObject({
        Category: ['1', '3'],
        PortalId: '653d3c3b-66b4-4251-b8be-97653a0a755c',
      });
      return { Code: 200, Count: rows.length, Data: rows };
    });
    const jobs = await normalized(key, ctx);
    expect(jobs.map((job) => job.detailUrl)).toEqual([
      host + '/intern/detail?jobAdId=018f0000-0000-4000-8000-000000009010',
      host + '/social/detail?jobAdId=018f0000-0000-4000-8000-000000009011',
      host + '/social/detail?jobAdId=018f0000-0000-4000-8000-000000009012',
    ]);
    expect(jobs.every((job) => job.recruitmentCategory === 'internship')).toBe(true);
  });

  it('社招排除实习，其他门户不套用广和通的尾标规则', async () => {
    const key = 'fibocom.social';
    const ctx = context(key, (req) => {
      expect(JSON.parse(req.body ?? '{}')).toMatchObject({ Category: ['1'] });
      return { Code: 200, Count: rows.length - 1, Data: rows.slice(1) };
    });
    expect((await normalized(key, ctx)).map((job) => job.title)).toEqual([
      '实习生招聘经理(J10003)',
      '实习生培训导师',
    ]);
    const other = 'dreame.social';
    const full = context(other, () => ({ Code: 200, Count: 1, Data: [rows[2]] }));
    expect(await normalized(other, full)).toMatchObject([{ recruitmentCategory: 'social' }]);
  });

  it('正文异常时仍能按尾标识别实习，未知用工性质不得伪装成空渠道', async () => {
    const key = 'fibocom.intern';
    const broken = { ...rows[2], Require: undefined, Duty: undefined };
    const ctx = context(key, () => ({ Code: 200, Count: 1, Data: [broken] }));
    expect((await discover(key, ctx)).jobs).toMatchObject([{ externalJobId: broken.Id }]);
    const invalid = context(key, () => ({
      Code: 200,
      Count: 1,
      Data: [{ ...rows[3], Kind: '待定' }],
    }));
    await expect(discover(key, invalid)).rejects.toMatchObject({ category: 'parse_changed' });
  });
});
