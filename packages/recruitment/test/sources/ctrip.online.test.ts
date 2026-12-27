import { checkOnlineSample } from './online-discovery.js';
import { describe, it, expect } from 'vitest';
import {
  createCtripAdapter,
  ctripSites,
  ctripRequest,
  parseCtripDetail,
  parseCtripJob,
  type CtripKey,
} from '../../src/sources/index.js';

const enabled = process.env.JOBHUNTER_ONLINE_SOURCES === '1';
const selected = new Set((process.env.JOBHUNTER_ONLINE_SOURCE ?? '').split(','));
describe.skipIf(!enabled)('Ctrip independent bounded production smoke (SWT-018)', () => {
  for (const key of Object.keys(ctripSites) as CtripKey[])
    it.skipIf(!selected.has('ctrip') && !selected.has(key))(
      `${key}: first/last plus one detail`,
      async () => {
        const adapter = createCtripAdapter(key);
        await checkOnlineSample(adapter, async (ctx, first, jobs) => {
          // 2、所有采样记录通过生产归一化，再独立读取一条 MJ 编号详情。
          for (const job of jobs) {
            const normalized = await adapter.normalize({ discovered: job, detail: null }, ctx);
            expect(normalized.job.description.length).toBeGreaterThan(0);
            expect(normalized.job.recruitmentCategory).toBe(
              ctripSites[key].channel === 'intern' ? 'internship' : ctripSites[key].channel,
            );
          }
          const detail = parseCtripDetail(
            (await ctx.http.request(ctripRequest(key, ctx, 1, first.externalJobId))).body,
            key,
            first.externalJobId,
          );
          const normalized = await adapter.normalize(
            { discovered: { ...first, raw: detail }, detail: null },
            ctx,
          );
          expect(normalized.job.locations).toEqual(
            detail.cityName?.trim() ? [detail.cityName.trim()] : [],
          );
          // 语言偏好必须产生中文地点，但不假设动态首职位永远位于上海。
          expect(
            jobs.some((job) => /[\u4e00-\u9fff]/.test(parseCtripJob(job.raw, key).cityName ?? '')),
          ).toBe(true);
        });
      },
      65000,
    );
});
