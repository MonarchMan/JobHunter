import { describe, expect, it } from 'vitest';
import { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import {
  defineBeisenCompany,
  type BeisenPortalSource,
} from '../../src/sources/catalog/definitions/beisen.js';
import { createDayeeCompanyMember } from '../../src/sources/catalog/definitions/dayee.js';
import { companySourceMember as eve } from '../../src/sources/companies/eve/catalog.js';
import { companySourceMember as atl } from '../../src/sources/companies/atl/catalog.js';
import { createBeisenCompanyRuntime } from '../../src/sources/shared/beisen/runtime.js';
import { createDayeeRuntime } from '../../src/sources/shared/dayee/runtime.js';

const company = { id: 901, slug: 'sample', name: '测试企业', aliases: [], industry: '测试' };
const campus: BeisenPortalSource = {
  id: 9001,
  channel: 'campus',
  host: 'school.example.org',
  route: 'campus',
  categories: ['2', '4'],
  portalId: 'sample',
};

describe('北森和大易的纯目录协议声明', () => {
  it('北森拒绝同一渠道对应多个门户，避免展示第一项而执行后一项', () => {
    const other = { ...campus, id: 9002, host: 'other.example.org' };
    for (const sources of [
      [campus, other],
      [other, campus],
    ]) {
      expect(() => defineBeisenCompany({ ...company, sources })).toThrow(/sample\.campus/);
    }
    const member = defineBeisenCompany({ ...company, sources: [campus] });
    expect(() =>
      createBeisenCompanyRuntime({
        ...member,
        protocol: { kind: 'beisen', portals: [campus, other] },
      }),
    ).toThrow(/Duplicate Beisen channel/);
  });

  it('北森单门户保留多类职位，运行时核对渠道、编号和入口', () => {
    const member = defineBeisenCompany({ ...company, sources: [campus] });
    expect(member.protocol.portals[0]?.categories).toEqual(['2', '4']);
    const registry = new AdapterRegistry();
    const runtime = createBeisenCompanyRuntime(member);
    for (const register of Object.values(runtime.adapters)) register(registry);
    expect(registry.keys()).toEqual(['sample.campus']);
    expect(registry.resolve('sample.campus', {}).metadata.canonicalEntryUrl).toBe(
      'https://school.example.org/campus/jobs',
    );
    for (const portals of [[], [{ ...campus, id: 9002 }], [{ ...campus, route: 'other' }]]) {
      expect(() =>
        createBeisenCompanyRuntime({ ...member, protocol: { kind: 'beisen', portals } }),
      ).toThrow(/sample\.campus/);
    }
  });

  it('大易同一渠道的附加分区必须使用独立的适配器键和来源 ID', () => {
    const part = { id: 9001, channel: 'social', type: 2, suite: 'SUabc123' } as const;
    expect(() =>
      createDayeeCompanyMember({ ...company, partitions: [part, { ...part, id: 9002 }] }),
    ).toThrow(/Duplicate adapter key: sample\.social/);
    expect(() =>
      createDayeeCompanyMember({ ...company, partitions: [part, { ...part, suffix: 'staff' }] }),
    ).toThrow(/Duplicate source ID/);
  });

  it('大易的社招和员工招聘分别绑定原始站点，组织条件不进入可编辑配置', () => {
    const runtime = createDayeeRuntime(eve);
    const registry = new AdapterRegistry();
    for (const register of Object.values(runtime.adapters)) register(registry);
    const social = eve.catalog.find((entry) => entry.channel.type === 'social');
    expect(social?.sources.map((source) => [source.adapterKey, source.id])).toEqual([
      ['eve.social', '018f0000-0000-7000-8000-000000000675'],
      ['eve.staff', '018f0000-0000-7000-8000-000000000676'],
    ]);
    const base = 'https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/';
    expect(registry.resolve('eve.social', {}).metadata.canonicalEntryUrl).toBe(
      base + 'social.html',
    );
    expect(registry.resolve('eve.staff', {}).metadata.canonicalEntryUrl).toBe(
      base + 'overseas.html',
    );
    expect(atl.protocol).toMatchObject({
      kind: 'dayee',
      sites: { 'atl.intern': { type: 12, employer: { orgCode: '0/9' } } },
    });
    expect(atl.catalog.flatMap((row) => row.sources.map((s) => s.config))).toEqual([{}, {}, {}]);
  });

  it('拒绝协议类型不符、站点缺失、网址错配或多余站点', () => {
    const beisen = defineBeisenCompany({ ...company, sources: [campus] });
    expect(() => createDayeeRuntime(beisen)).toThrow(/Expected Dayee protocol/);
    expect(() => createBeisenCompanyRuntime(eve)).toThrow(/Expected Beisen protocol/);
    if (atl.protocol?.kind !== 'dayee') throw new Error('缺少大易协议');
    const original = atl.protocol.sites;
    const intern = original['atl.intern'];
    if (!intern) throw new Error('缺少大易实习分区');
    for (const sites of [
      {},
      { ...original, 'atl.intern': { ...intern, entryUrl: 'https://other.example.org/' } },
      { ...original, 'atl.extra': intern },
    ]) {
      expect(() => createDayeeRuntime({ ...atl, protocol: { kind: 'dayee', sites } })).toThrow(
        /Dayee site/,
      );
    }
  });
});
