import { checkOnlineSample } from './online-discovery.js';
import { describe, it, expect } from 'vitest';
import { createMihoyoAdapter, mihoyoSites, type MihoyoKey } from '../../src/sources/index.js';

const enabled = process.env.JOBHUNTER_ONLINE_SOURCES === '1';
const selected = new Set((process.env.JOBHUNTER_ONLINE_SOURCE ?? '').split(','));
describe.skipIf(!enabled)('Mihoyo independent production smoke (SWT-019)', () => {
  for (const key of Object.keys(mihoyoSites) as MihoyoKey[])
    it.skipIf(!selected.has('mihoyo') && !selected.has(key))(
      `${key}: first/last and one required detail`,
      async () => {
        const adapter = createMihoyoAdapter(key);
        await checkOnlineSample(adapter, async (ctx, first) => {
          // 2、只为第一条调用真实 required 详情，身份/招聘性质/开放状态由生产解析器核验。
          if (!adapter.fetchDetail) throw new Error('Missing required detail.');
          const detail = await adapter.fetchDetail(first, ctx);
          const normalized = await adapter.normalize({ discovered: first, detail }, ctx);
          expect(normalized.job.recruitmentCategory).toBe(
            mihoyoSites[key].channel === 'intern' ? 'internship' : mihoyoSites[key].channel,
          );
          if (detail.description) expect(normalized.job.description).toContain(detail.description);
          if (detail.jobRequire) expect(normalized.job.description).toContain(detail.jobRequire);
          expect(normalized.job.publishedAt).toBeNull();
        });
      },
      65000,
    );
});
