import { expect } from 'vitest';
import { assertExamples } from '../../../scripts/test/examples.js';
import { skippedJobFields } from '../src/platform/application/platform-job-log.js';

// 预期值独立列举所有公开路径，不能从实现反推链接。
assertExamples([
  ['boss', 'A~1', 'https://www.zhipin.com/job_detail/A~1.html'],
  ['zhilian', 'Z-1', 'https://www.zhaopin.com/jobdetail/Z-1.htm'],
  ['zhilian', 'Z_2', 'https://xiaoyuan.zhaopin.com/job/Z_2'],
  ['51job', '123', 'https://jobs.51job.com/shanghai/123.html'],
  ['51job', '456', 'https://campus.51job.com/example/job.html'],
  ['liepin', 'job:321', 'https://www.liepin.com/job/321.shtml'],
  ['liepin', 'a:12', 'https://www.liepin.com/a/12.shtml'],
  ['liepin', 'lptjob:45', 'https://www.liepin.com/lptjob/45'],
] as const)('%s 日志只保留公开职位 %s 及无参数链接', (provider, externalJobId, detailUrl) => {
  const fields = { externalJobId, title: '实习生', company: '某公司' };
  const job = {
    ...fields,
    sourceUrl: detailUrl + '?lid=private&securityId=temporary#hidden',
    description: '正文',
    securityId: 'private',
    cookie: 'cookie',
  };
  expect(skippedJobFields(provider, job)).toEqual({ ...fields, detailUrl });
});

assertExamples([
  ['boss', 'B1', 'https://user:password@www.zhipin.com/job_detail/B1.html'],
  ['boss', 'B1', 'https://www.zhipin.com.evil.example/job_detail/B1.html'],
  ['boss', 'B1', 'https://www.zhipin.com/job_detail/B2.html'],
  ['zhilian', 'Z1', 'https://www.zhipin.com/job_detail/Z1.html'],
  ['zhilian', 'Z1', 'https://www.zhaopin.com/jobdetail/Z1.htm/private'],
  ['51job', '123', 'http://jobs.51job.com/shanghai/123.html'],
  ['51job', '123', 'https://jobs.51job.com/shanghai/999.html'],
  ['51job', '123', undefined],
  ['liepin', 'job:123', 'https://www.liepin.com/a/123.shtml'],
  ['liepin', 'a:123', 'javascript:alert(1)'],
] as const)('%s 未核实的链接留空并保留职位 %s', (provider, externalJobId, sourceUrl) => {
  const fields = { externalJobId, title: '测试工程师', company: '某公司' };
  expect(skippedJobFields(provider, { ...fields, sourceUrl })).toEqual({
    ...fields,
    detailUrl: null,
  });
});
