import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { mergeFeishuPortals } from '../../shared/feishu/merge-portals.js';
import { campus, companySourceMember, intern, social } from './catalog.js';

const company = { slug: 'desaysv', name: '德赛西威' };

/** 校园门户隐藏招聘性质，仅已核实项目允许分流，未知项目需重新核验。 */
function projectType(name: string): 'internship' | 'campus' | undefined {
  if (name === '日常实习生招聘项目') return 'internship';
  if (/^20\d{2}届(?:校园招聘|算法人才专项招聘|国际化人才专项招聘|北极星计划专项招聘)$/u.test(name))
    return 'campus';
  return undefined;
}

/** 两入口使用不同职类字典，不将一个入口的筛选编号传给另一个。 */
function studentChannel(
  channel: 'intern' | 'campus',
): ReturnType<typeof createFeishuChannelAdapter> {
  const first = createFeishuChannelAdapter({ company, channel, entryUrl: intern });
  const second = createFeishuChannelAdapter({
    company,
    channel,
    entryUrl: campus,
    subjects: { get: projectType },
  });
  return channel === 'intern'
    ? mergeFeishuPortals(['intern', first], ['campus', second])
    : mergeFeishuPortals(['campus', second], ['intern', first]);
}

/** 社招使用独立门户，校园和实习按官网项目及职位性质做并集。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'desaysv.intern': (registry) => {
      registry.register(studentChannel('intern'));
    },
    'desaysv.campus': (registry) => {
      registry.register(studentChannel('campus'));
    },
    'desaysv.social': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company,
          channel: 'social',
          entryUrl: social,
          direction: 'functionCategory',
        }),
      );
    },
  },
};
