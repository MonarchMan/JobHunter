import type { WebProfileDetail } from '@jobhunter/user/contracts/web';

/** 版本概览与提取审核共用章节名称，避免显示内部字段名。 */
export const fieldLabels: Readonly<Record<string, string>> = {
  matchingConstraints: '匹配条件',
  basicInfo: '基本信息',
  targetRoles: '岗位方向',
  intendedRoles: '意向岗位',
  preferences: '求职偏好',
  education: '教育经历',
  workExperience: '工作经历',
  projects: '项目经历',
  works: '作品',
  competitions: '竞赛',
  certificates: '证书',
  languages: '语言',
  professionalSkills: '专业技能',
  selfEvaluation: '自我评价',
  skills: '匹配技能',
  domains: '行业领域',
  yearsOfExperience: '工作年限',
  managementExperience: '管理经验',
};

/** 按一级字段找出相对基线发生变化的章节，保留审核所需的新值。 */
export function versionDifferences(
  version: WebProfileDetail['current'],
  baseline: WebProfileDetail['current'],
): [string, unknown][] {
  return Object.entries(version.effective).filter(
    ([key, value]) =>
      JSON.stringify(value) !==
      JSON.stringify(baseline.effective[key as keyof typeof baseline.effective]),
  );
}
