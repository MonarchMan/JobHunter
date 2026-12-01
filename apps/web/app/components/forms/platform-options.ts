import {
  platformDefinitions,
  platformProviderKeys,
} from '@jobhunter/recruitment/contracts/platform';

/** 职位与来源页面按内置平台顺序展示名称和本地 Logo。 */
export const platformOptions = platformProviderKeys.map((value) => ({
  value,
  label: platformDefinitions[value].label,
  iconSrc: `/assets/company-logos/${value}.jpg`,
}));
