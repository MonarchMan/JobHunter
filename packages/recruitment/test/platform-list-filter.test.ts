import { expect, it } from 'vitest';
import type { PlatformListFilters } from '../src/contracts/profile-search.js';
import { platformFilterReason } from '../src/platform/application/platform-list-filter.js';

const filters: PlatformListFilters = {
  blockedCompanies: ['甲公司', 'ABC'],
  excludedTitleTerms: ['销售', 'BD'],
  recruitmentCategories: ['campus'],
  minMonthlySalary: 12_000,
  maxMonthlySalary: 25_000,
};
const sample = { company: '甲公司研究院', title: '工程师', salary: '面议' };

it('公司只匹配全名，标题按排除词命中，未设置条件时不过滤', () => {
  const job = { ...sample, company: 'Ａ ｂ C', title: '校招销售' };
  expect(platformFilterReason(job)).toBeNull();
  expect(platformFilterReason(sample, filters)).toBeNull();
  expect(platformFilterReason(job, filters)).toBe('blocked_company');
  expect(platformFilterReason({ ...sample, title: '区域ＢＤ' }, filters)).toBe('excluded_title');
});

it.each(['实习生', '社招工程师', '社会招聘', 'Software intern', 'Internship'])(
  '排除明确类别 %s',
  (title) => {
    expect(platformFilterReason({ ...sample, title }, filters)).toBe('recruitment_category');
  },
);

it.each(['应届', '全职', 'International', '非实习', '不限校招社招', '校招实习', '校园招聘'])(
  '保留未明确不匹配的类别 %s',
  (title) => {
    expect(platformFilterReason({ ...sample, title }, filters)).toBeNull();
  },
);

it.each(['8-10K', '5千-1万', '26K-35K·15薪', '2.6-3万元/月', '月薪9000元', '8000-9000元/月'])(
  '排除不相交的月薪 %s',
  (salary) => {
    expect(platformFilterReason({ ...sample, salary }, filters)).toBe('salary');
  },
);

it.each([
  '10-12K',
  '2.5-3万/月',
  '20-25万',
  '20K-35K·15薪',
  '200元/天',
  '10万/年',
  '5000',
  '8-3K',
  '面议',
])('保留重叠和不确定的薪资 %s', (salary) => {
  expect(platformFilterReason({ ...sample, salary }, filters)).toBeNull();
});
