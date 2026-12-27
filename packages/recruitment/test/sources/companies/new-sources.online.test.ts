import { expect, it } from 'vitest';
import {
  createNeteaseSocialAdapter,
  createOppoCampusAdapter,
  createOppoInternAdapter,
  createOppoSocialAdapter,
  createVivoSocialAdapter,
  createVivoCampusAdapter,
  createVivoInternAdapter,
  createXiaomiCampusAdapter,
  createXiaomiInternAdapter,
  createXiaomiSocialAdapter,
} from '../../../src/sources/index.js';
import { firstOnlineJob } from '../online-discovery.js';

const online = process.env.JOBHUNTER_ONLINE_SOURCES === '1';
const selected = new Set(
  (process.env.JOBHUNTER_ONLINE_SOURCE ?? '').split(',').map((value) => value.trim().toLowerCase()),
);

// 保留原有公司级与渠道级开关，例如 vivo 只采集社招，校园渠道需要分别选择。
for (const [gate, channel, create, pageSize] of [
  ['xiaomi', 'campus', createXiaomiCampusAdapter, 100],
  ['xiaomi', 'social', createXiaomiSocialAdapter, 100],
  ['xiaomi', 'intern', createXiaomiInternAdapter, 100],
  ['vivo', 'social', createVivoSocialAdapter, 100],
  ['oppo', 'intern', createOppoInternAdapter, 100],
  ['netease', 'mixed', createNeteaseSocialAdapter, 100],
  ['vivo-campus', 'campus', createVivoCampusAdapter, 300],
  ['vivo-intern', 'intern', createVivoInternAdapter, 300],
  ['oppo-campus', 'campus', createOppoCampusAdapter, 300],
  ['oppo-social', 'social', createOppoSocialAdapter, 200],
] as const) {
  const name = gate.includes('-') ? gate : `${gate}-${channel}`;
  it.skipIf(!online || !selected.has(gate))(`${name} 官网完整列表与首条职位`, async () => {
    const adapter = create();
    const job = await firstOnlineJob(adapter, pageSize, { budgetMs: 180_000, timeoutMs: 30_000 });
    const host = new URL(job.detailUrl).hostname;
    if (gate.includes('-')) {
      expect(job.recruitmentCategory).toBe(channel === 'intern' ? 'internship' : channel);
      expect(job.description.length).toBeGreaterThan(0);
      if (gate.startsWith('vivo-')) expect(host).toBe('hr-campus.vivo.com');
    } else {
      expect(adapter.metadata.officialHosts).toContain(host);
    }
  });
}
